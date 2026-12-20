import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'svelte';
import { startNewChat } from '$lib/test/startNewChat';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import AgentChat from './AgentChat.svelte';
import type { ChatAiChoiceOption } from '$lib/chat-ai-choice';

/**
 * portal#2994: the chat page's side of the server-owned turn (hadron-server#1418).
 *
 *  - Every send carries its own `clientKey`; a lost answer is sent again ONCE with the SAME key (the server returns the
 *    stored turn, no second model call), and a new send is a new key.
 *  - Twice without an answer, the turn may have run: the chat reloads, and the text is NOT put back in the input.
 *  - A saved turn (409 + partialTurn) reloads with the route's copy and leaves the input empty (portal#916's path).
 *  - server#6226: the turn carries the picked AI config, so the picker stays usable in a started chat.
 */
const CHOICES: ChatAiChoiceOption[] = [
  { value: 'default', name: 'default', provider: null, model: null, isDefault: true, isAppChatbotConfig: false, unavailableReason: null },
  { value: 'cfg-fast', name: 'fast', provider: 'anthropic', model: 'haiku', isDefault: false, isAppChatbotConfig: true, unavailableReason: null },
];

// portal#3485: the two rows the #3464 reads answer with: the chat as it stood before the save, and the reply the save
// added. (Not "old": the scroll-up page below is the OLDER page, a different thing.)
const BEFORE_SAVE_ROW = { role: 'user', content: 'hello there', seq: 1, createdAt: '2026-12-07T00:00:00Z' };
const SAVED_ROW = { role: 'assistant', content: 'the saved reply', seq: 2, createdAt: '2026-12-07T00:00:01Z' };

let resumeGate: Promise<void> | null = null;
// portal#3464: per read, so a test can hold one resume read and let another through, and have each answer differ.
// `n` counts the resume reads of this test, from 1.
let resumeHold: ((n: number) => Promise<void> | null) | null = null;
let resumeMessages: ((n: number) => Array<Record<string, unknown>>) | null = null;
let resumeHasOlder = false;
// portal#3485: a read that answers 500 (the reload of a partial turn failing while another read of the chat succeeds).
let resumeFails: ((n: number) => boolean) | null = null;
// portal#3485: the scroll-up page the /older request answers with.
let olderMessages: Array<Record<string, unknown>> = [];
// portal#3485: requests the stub has taken and not yet answered, as tokens (each with its URL) in a map that `stub()` empties for each test:
// an earlier test's parked turn is never answered, and must not count here. A held request counts, so `idle()` is only
// meaningful once every gate has been released.
const inflight = new Map<symbol, string>();
let startGate: Promise<void> | null = null;
let startAnswer: Record<string, unknown> = {};
let listed: Array<Record<string, unknown>> = [];
type Turn = (body: Record<string, unknown>) => Response | Promise<Response>;
const bodies: Array<{ url: string; body: Record<string, unknown> }> = [];
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
function stub(turn: Turn) {
  bodies.length = 0;
  inflight.clear();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const token = Symbol('request');
    inflight.set(token, String(input).replace(/\?.*/, ''));
    try { return await answerFetch(input, init, turn); } finally { inflight.delete(token); }
  }));
}
async function answerFetch(input: RequestInfo | URL, init: RequestInit | undefined, turn: Turn): Promise<Response> {
  const url = String(input).replace(/\?.*/, '');
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  bodies.push({ url, body });
  if (url.includes('/api/agent-chat/list')) return json({ chats: listed });
  if (url.includes('/api/agent-chat/start')) {
    if (startGate) await startGate;
    return json({ chatId: 'chats:c1', conversationName: 'c', stageName: 's', welcomeMessage: null, welcomeError: null, scope: 'private', ...startAnswer });
  }
  if (url.includes('/api/agent-chat/older')) {
    return json({ messages: olderMessages, hasOlder: false });
  }
  if (url.includes('/api/agent-chat/resume')) {
    // `n` counts the resume reads of this test, from 1, in the order the stub receives them: it is the read's identity.
    const n = bodies.filter((b) => b.url === '/api/agent-chat/resume').length;
    if (resumeGate) await resumeGate;
    const held = resumeHold?.(n);
    if (held) await held;
    if (resumeFails?.(n)) return json({ error: 'resume failed' }, 500);
    const messages = resumeMessages?.(n) ?? [BEFORE_SAVE_ROW];
    return json({ chat: { title: 'c', conversationName: 'c', stageName: 's', scope: 'private', aiConfigChoice: null }, messages, hasOlder: resumeHasOlder });
  }
  if (url.includes('/api/agent-chat/turn')) return turn(body);
  return json({});
}
const turns = () => bodies.filter((b) => b.url === '/api/agent-chat/turn').map((b) => b.body);
const box = () => document.querySelector('textarea') as HTMLTextAreaElement;
const text = () => document.body.textContent ?? '';

async function until(ready: () => boolean, what: string | (() => string), ms = 2000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error(`timed out after ${ms}ms waiting for ${typeof what === 'function' ? what() : what}`);
    await wait(5);
  }
  await tick();
}
/**
 * portal#3485: the page has settled. Waits for the stub to hold no request, then lets the microtasks and the effects
 * those answers started run. It replaces a fixed `wait(60)` before an ABSENCE assertion: that passed on a slow machine
 * for the wrong reason (nothing had run yet) and cost 60ms on a fast one. Release every gate before calling it.
 */
async function idle(): Promise<void> {
  const outstanding = () => `every request to be answered; still out: ${[...inflight.values()].join(', ')}`;
  await until(() => inflight.size === 0, outstanding);
  await settle();
  await until(() => inflight.size === 0, () => `no request started by the answers; ${outstanding()}`);
}
// An in-flight token clears when `answerFetch` returns, not when the page has consumed the body or run the effects the
// answer started. One macrotask lets the body's promise chain finish; `tick(10)` then flushes the effects. Measured on
// this file at this head: `tick()` in place of `tick(10)`, and no macrotask at all, both pass all 47 tests, so no test
// here tells them apart; the macrotask and the 10 are margin against a longer chain, not something a test pins.
async function settle(): Promise<void> {
  await wait(0);
  await tick(10);
}
// Holds read `n` and returns its release. One hold at a time: it replaces `resumeHold`, so a second call replaces
// the first and only one read is ever held. The release is only set once the stub has taken the read, so a test
// that releases early fails here, naming the read, instead of throwing "release is not a function".
function holdRead(n: number): () => void {
  let release: (() => void) | null = null;
  resumeHold = (k) => (k === n ? new Promise<void>((r) => { release = r; }) : null);
  return () => {
    expect(release, `read ${n} was never taken, so there is nothing to release`).not.toBeNull();
    release!();
  };
}

async function send(message: string) {
  box().value = message;
  box().dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
  [...document.querySelectorAll('button')].find((b) => /send/i.test(`${b.getAttribute('aria-label') ?? ''} ${b.textContent ?? ''}`))!.click();
}
const live = new Set<Mounted<Record<string, unknown>>>();
async function openNewChat(props: Partial<ComponentProps<typeof AgentChat>> = {}) {
  const m = mountComponent(AgentChat, { agentId: 'a1', appId: 'app-1', ...props }) as unknown as Mounted<Record<string, unknown>>;
  live.add(m);
  await until(() => bodies.some((b) => b.url === '/api/agent-chat/list'), 'the chat list');
  startNewChat();
  await until(() => box()?.disabled === false, 'the new chat to become active');
  return m;
}
afterEach(() => {
  startAnswer = {};
  listed = [];
  for (const m of live) {
    try { m.unmount(); } catch { /* already unmounted */ }
  }
  live.clear();
  resumeGate = null;
  resumeHold = null;
  resumeMessages = null;
  resumeHasOlder = false;
  resumeFails = null;
  olderMessages = [];
  startGate = null;
  vi.unstubAllGlobals();
});

describe('AgentChat: the server-owned turn (#2994)', () => {
  it('each send carries its own clientKey', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    await send('one');
    await until(() => turns().length === 1 && text().includes('ok'), 'the first reply');
    await send('two');
    await until(() => turns().length === 2, 'the second send');
    const [a, b] = turns();
    expect(typeof a.clientKey).toBe('string');
    expect((a.clientKey as string).length).toBeGreaterThan(0);
    expect(a.clientKey).not.toBe(b.clientKey);
  });

  it('a lost answer is sent again once with the same key, and the stored reply is shown', async () => {
    let n = 0;
    stub(() => {
      n++;
      if (n === 1) throw new TypeError('Failed to fetch');
      return json({ assistantMessage: 'stored reply', replayed: true });
    });
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it('twice without an answer: the chat reloads and the text is not put back in the input', async () => {
    stub(() => { throw new TypeError('Failed to fetch'); });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  // Review on #2994: an answer that doesn't prove what the server did is a lost answer, not a refusal.
  it('a proxy page (non-JSON 504) is a lost answer: the same key once more, and the stored reply shows', async () => {
    let n = 0;
    stub(() => (++n === 1 ? new Response('<html>Gateway Timeout</html>', { status: 504 }) : json({ assistantMessage: 'stored reply', replayed: true })));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it('a 5xx twice reloads and never refills: the turn may have run', async () => {
    stub(() => json({ error: 'Chat request failed. Please try again.', code: 'failed' }, 500));
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
  });

  it('busy on the same-key retry is this send\'s own turn still running: reload, never refill', async () => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return json({ error: 'Another reply in this chat is still being written. Wait for it to finish, then send again.', code: 'turnBusy', retryable: true }, 409);
    });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(box().value).toBe('');
  });

  // Blind review on #3052 (B1): a refusal of the retry says nothing about the first attempt, which may have run.
  it.each([
    ['a rate limit (429)', 429, { error: 'Too many messages. Wait 17 seconds, then send again.', code: 'rateLimited', retryAfterSeconds: 17 }],
    ['a lapsed session (401)', 401, { error: 'Unauthorized' }],
  ])('a lost answer then %s on the same-key retry: reload, never refill', async (_label, status, refusal) => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return json(refusal, status as number);
    });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  // Blind review on #3052 (B2): valid JSON in the wrong shape proves nothing, either way.
  it('a 200 without a reply ({}) is a lost answer: the same key once more, and the stored reply shows', async () => {
    let n = 0;
    stub(() => (++n === 1 ? json({}) : json({ assistantMessage: 'stored reply', replayed: true })));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('stored reply'), 'the replayed reply');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
  });

  it.each([
    ['a 200 of {}', () => json({})],
    ['a 200 array', () => json([{ assistantMessage: 'x' }])],
    ['a 4xx of {}', () => json({}, 409)],
    ['a 4xx array', () => json([], 400)],
  ])('%s twice: reload, never an empty bubble and never a refill', async (_label, answer) => {
    stub(answer);
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    expect(turns()).toHaveLength(2);
    expect(box().value).toBe('');
    expect(text()).toMatch(/couldn't confirm your message was sent/);
  });

  it('the composer stays busy until the reload is done, so a new send cannot be overwritten by it', async () => {
    let release!: () => void;
    resumeGate = new Promise((r) => { release = r; });
    stub(() => { throw new TypeError('Failed to fetch'); });
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload to start');
    await tick();
    expect(box().disabled).toBe(true);
    release();
    await until(() => text().includes("couldn't confirm"), 'the notice');
    expect(box().disabled).toBe(false);
  });

  it('a saved turn reloads with the route\'s copy and leaves the input empty', async () => {
    stub(() => json({ error: 'Your message was saved, but the AI provider refused the call, so there is no reply. Send another message to try again.', code: 'turnLlmFailed', partialTurn: true }, 409));
    await openNewChat();
    await send('hello there');
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume'), 'the reload');
    await until(() => text().includes('AI provider refused the call'), 'the notice');
    expect(turns()).toHaveLength(1);
    expect(box().value).toBe('');
  });

  it('a definitive 409 on the first attempt (nothing written) rolls back and refills, as before', async () => {
    stub(() => json({ error: 'Another reply in this chat is still being written. Wait for it to finish, then send again.', code: 'turnBusy', retryable: true }, 409));
    await openNewChat();
    await send('hello there');
    await until(() => text().includes('still being written'), 'the refusal');
    expect(box().value).toBe('hello there');
    expect(bodies.some((b) => b.url === '/api/agent-chat/resume')).toBe(false);
  });

  // portal#3421 (hadron-server#7007): a returned QUOTA_EXCEEDED stored nothing. It is told apart by its code alone.
  const NOT_SENT = "This App's AI allowance for today ran out, so your message was not sent.";
  const quotaRefusal = () => json({ error: NOT_SENT, code: 'turnQuotaExceeded' }, 429);
  const bubbles = () => [...document.querySelectorAll('[data-testid="chat-message"], .justify-end')].filter((e) => e.textContent?.includes('keep my words'));
  const resumed = () => bodies.some((b) => b.url === '/api/agent-chat/resume');

  it('a quota refusal keeps the typed text, says it was not sent, and a resend is a new turn (a)', async () => {
    stub(quotaRefusal);
    await openNewChat();
    await send('keep my words');
    await until(() => text().includes('was not sent'), 'the refusal');
    expect(box().value).toBe('keep my words');
    expect(bubbles()).toHaveLength(0);
    expect(resumed()).toBe(false);
    await send('keep my words');
    await until(() => turns().length === 2 && box().value === 'keep my words', 'the second refusal');
    expect(turns()[1].clientKey).not.toBe(turns()[0].clientKey);
  });

  it('a lost answer, then the quota refusal replayed on the same-key retry: the text is kept (b)', async () => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return quotaRefusal();
    });
    await openNewChat();
    await send('keep my words');
    await until(() => text().includes('was not sent'), 'the refusal');
    expect(turns()).toHaveLength(2);
    expect(turns()[1].clientKey).toBe(turns()[0].clientKey);
    expect(box().value).toBe('keep my words');
    expect(bubbles()).toHaveLength(0);
    expect(resumed()).toBe(false);
    expect(text()).not.toMatch(/couldn't confirm/);
  });

  it('a thrown quota refusal on the retry says nothing about the first attempt: still reload, no refill (c)', async () => {
    let n = 0;
    stub(() => {
      if (++n === 1) throw new TypeError('Failed to fetch');
      return json({ error: 'Nothing was sent.', code: 'quotaExceeded' }, 429);
    });
    await openNewChat();
    await send('keep my words');
    await until(resumed, 'the reload');
    expect(box().value).toBe('');
  });

  it('a quota refusal that lands after the reader moved to another chat changes nothing there', async () => {
    listed = [{ id: 'chats:c2', loc: 'chats:c2', title: 'Other chat', scope: 'private' }];
    let answer!: (r: Response) => void;
    stub(() => new Promise<Response>((r) => { answer = r; }));
    await openNewChat();
    await send('keep my words');
    await until(() => turns().length === 1, 'the send');
    [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Other chat'))!.click();
    await until(() => text().includes('hello there'), 'the other chat');
    answer(quotaRefusal());
    await idle();
    await tick();
    expect(text()).toContain('hello there');
    expect(text()).not.toContain('was not sent');
    expect(box().value).toBe('');
  });

  it('a quota refusal that lands after the chat was left and reopened keeps the loaded messages and the text', async () => {
    listed = [
      { id: 'chats:c1', loc: 'chats:c1', title: 'First chat', scope: 'private' },
      { id: 'chats:c2', loc: 'chats:c2', title: 'Other chat', scope: 'private' },
    ];
    let answer!: (r: Response) => void;
    stub(() => new Promise<Response>((r) => { answer = r; }));
    const row = (title: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(title))!;
    await openNewChat();
    await send('keep my words');
    await until(() => turns().length === 1, 'the send');
    const reads = () => bodies.filter((b) => b.url === '/api/agent-chat/resume').length;
    row('Other chat').click();
    await until(() => reads() === 1 && text().includes('hello there'), 'the other chat');
    row('First chat').click();
    await until(() => reads() === 2 && text().includes('hello there'), 'the first chat again');
    answer(quotaRefusal());
    await until(() => text().includes('was not sent'), 'the refusal');
    expect(text()).toContain('hello there');
    expect(box().value).toBe('keep my words');
  });

  // portal#3429: the reader can open another chat while a turn is out. Its late answer belongs to the chat it was sent in.
  describe('a late answer and a chat opened since (#3429)', () => {
    const row = (title: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(title))!;
    const reads = () => bodies.filter((b) => b.url === '/api/agent-chat/resume').length;
    let answer!: (r: Response) => void;
    async function sendThenOpenOther() {
      listed = [
        { id: 'chats:c1', loc: 'chats:c1', title: 'First chat', scope: 'private' },
        { id: 'chats:c2', loc: 'chats:c2', title: 'Other chat', scope: 'private' },
      ];
      stub(() => new Promise<Response>((r) => { answer = r; }));
      await openNewChat();
      await send('keep my words');
      await until(() => turns().length === 1, 'the send');
      row('Other chat').click();
      await until(() => reads() === 1 && text().includes('hello there'), 'the other chat');
    }
    async function land(response: Response) {
      answer(response);
      await wait(30);
      await tick();
    }
    const refusal = () => json({ error: 'Another reply is still being written.', code: 'turnBusy' }, 409);
    const moved = () => json({ assistantMessage: 'late reply', stageTransitioned: true, newStageName: 'NEXT-STAGE', conversationHandoff: 'HANDOFF-CONVERSATION' });

    it('a late refusal removes no message there, fills no composer and shows no notice', async () => {
      await sendThenOpenOther();
      await land(refusal());
      expect(text()).toContain('hello there');
      expect(box().value).toBe('');
      expect(text()).not.toContain('still being written');
      expect(box().disabled).toBe(false);
    });

    it('a late success with a stage transition adds no reply, moves no stage and shows no toast there', async () => {
      await sendThenOpenOther();
      const lists = () => bodies.filter((b) => b.url === '/api/agent-chat/list').length;
      const before = lists();
      await land(moved());
      // The sent chat's row still moved, so the list is read again.
      expect(lists()).toBe(before + 1);
      expect(text()).toContain('hello there');
      expect(text()).not.toContain('late reply');
      expect(text()).not.toContain('NEXT-STAGE');
      expect(text()).not.toContain('HANDOFF-CONVERSATION');
      expect(box().disabled).toBe(false);
    });

    it('a late refusal in the reopened chat keeps its loaded messages and gives the text back', async () => {
      await sendThenOpenOther();
      row('First chat').click();
      await until(() => reads() === 2 && text().includes('hello there'), 'the first chat again');
      await land(refusal());
      expect(text()).toContain('hello there');
      expect(text()).toContain('still being written');
      expect(box().value).toBe('keep my words');
    });

    it('a late partial turn in the reopened chat reloads it and says the message is saved (portal#3447)', async () => {
      await sendThenOpenOther();
      row('First chat').click();
      await until(() => reads() === 2 && text().includes('hello there'), 'the first chat again');
      await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
      await until(() => reads() === 3, 'the reload');
      expect(text()).toContain('Your reply was saved here.');
      expect(box().value).toBe('');
      // once: nothing reads a fourth time, and the reopened chat is still on screen
      await idle();
      expect(reads()).toBe(3);
      expect(text()).toContain('hello there');
    });

    it('a late partial turn while a different chat is open reloads nothing and shows no notice there', async () => {
      await sendThenOpenOther();
      await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
      await idle();
      expect(reads()).toBe(1);
      expect(text()).toContain('hello there');
      expect(text()).not.toContain('Your reply was saved here.');
      expect(box().disabled).toBe(false);
    });

    it('a draft typed in the reopened chat survives the late partial turn reload', async () => {
      await sendThenOpenOther();
      row('First chat').click();
      await until(() => reads() === 2 && text().includes('hello there'), 'the first chat again');
      const field = box();
      field.value = 'my next message';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      await tick();
      await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
      await until(() => reads() === 3, 'the reload');
      expect(text()).toContain('Your reply was saved here.');
      expect(box().value).toBe('my next message');
    });

    it('a late success in the reopened chat reloads it instead of appending the reply a second time', async () => {
      await sendThenOpenOther();
      row('First chat').click();
      await until(() => reads() === 2 && text().includes('hello there'), 'the first chat again');
      // Held, so what the screen shows before the reload returns is what is checked.
      let release!: () => void;
      resumeGate = new Promise<void>((r) => { release = r; });
      await land(json({ assistantMessage: 'late reply' }));
      await until(() => reads() === 3, 'the reload');
      expect(text()).not.toContain('late reply');
      release();
      await idle();
      expect(box().value).toBe('');
    });

    // portal#3464: the answer lands while the reopened chat's OWN read is still out. Two reads of one chat are then in
    // flight, and the reader must end on the newer one's rows and, for a partial turn, its saved notice.
    describe('an answer that lands inside the reopened chat\'s own read (portal#3464)', () => {
      async function reopenHeld() {
        await sendThenOpenOther();
        let release!: () => void;
        resumeGate = new Promise<void>((r) => { release = r; });
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        return release;
      }

      it('a partial turn inside the reopen read still shows the saved notice and reloads the chat', async () => {
        const release = await reopenHeld();
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => reads() === 3, 'the reload');
        release();
        await until(() => text().includes('hello there'), 'the chat rows');
        await until(() => text().includes('Your reply was saved here.'), 'the saved notice');
        expect(box().value).toBe('');
        await idle();
        expect(reads()).toBe(3);
      });

      it('a late success inside the reopen read leaves the reopened chat loaded, with no second reply and no notice', async () => {
        const release = await reopenHeld();
        await land(json({ assistantMessage: 'late reply' }));
        await until(() => reads() === 3, 'the reload');
        release();
        await until(() => text().includes('hello there'), 'the chat rows');
        await idle();
        expect(text()).not.toContain('late reply');
        expect(text()).not.toContain('Your message is saved in this chat.');
        expect(reads()).toBe(3);
        expect(box().disabled).toBe(false);
        expect(box().value).toBe('');
      });

      it('when the reopen read answers last with rows from before the save, the newer read\'s rows stay', async () => {
        // read 1 = the first open, 2 = the reopen (before the save), 3 = the partial-turn reload (after it)
        resumeMessages = (n) => (n >= 3 ? [BEFORE_SAVE_ROW, SAVED_ROW] : [BEFORE_SAVE_ROW]);
        await sendThenOpenOther();
        const releaseReopen = holdRead(2);
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => text().includes('the saved reply'), 'the reload rows');
        releaseReopen();
        await idle();
        expect(text()).toContain('the saved reply');
        expect(text()).toContain('Your reply was saved here.');
      });

      it('a late success inside a reopen read that predates the save ends on the saved reply, not the old rows', async () => {
        resumeMessages = (n) => (n >= 3 ? [BEFORE_SAVE_ROW, SAVED_ROW] : [BEFORE_SAVE_ROW]);
        await sendThenOpenOther();
        const releaseReopen = holdRead(2);
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        await land(json({ assistantMessage: 'late reply' }));
        await until(() => text().includes('the saved reply'), 'the reload rows');
        releaseReopen();
        await idle();
        expect(text()).toContain('the saved reply');
        expect(text()).not.toContain('late reply');
      });

      it('when the reload answers last, its rows replace the reopen read\'s, and the notice shows', async () => {
        resumeMessages = (n) => (n >= 3 ? [BEFORE_SAVE_ROW, SAVED_ROW] : [BEFORE_SAVE_ROW]);
        await sendThenOpenOther();
        const releaseReload = holdRead(3);
        row('First chat').click();
        await until(() => reads() === 2 && text().includes('hello there'), 'the reopen read');
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => reads() === 3, 'the reload');
        expect(text()).not.toContain('the saved reply');
        releaseReload();
        await until(() => text().includes('the saved reply'), 'the reload rows');
        expect(text()).toContain('Your reply was saved here.');
      });
    });

    // portal#3485 (blind F4 and local F1 on #3479): pins for the fence #3464 moved from the window generation to the
    // chat epoch. `chatEpoch` moves when a chat is BEGUN; a read landing or a scroll-up page never moves it.
    describe('the chat epoch fence (portal#3485)', () => {
      const scrollUp = () => {
        // The message pane (the chat list scrolls too). jsdom does no layout, so its `scrollTop` is 0, which is at the
        // top: under `LOAD_OLDER_THRESHOLD_PX`, so the scroll event alone makes the component load the older page.
        const pane = document.querySelector('[data-testid="agent-chat-messages"]');
        expect(pane, 'the message pane').toBeTruthy();
        expect((pane as HTMLElement).scrollTop).toBe(0);
        pane!.dispatchEvent(new Event('scroll'));
      };
      // Everything the stub holds is the parked turn alone: the reads it was waiting on have answered and applied.
      const onlyTheTurnIsOut = async () => {
        await until(() => inflight.size === 1, () => `only the parked turn to be out; out: ${[...inflight.values()].join(', ')}`);
        await settle();
      };
      const olderReads = () => bodies.filter((b) => b.url === '/api/agent-chat/older').length;

      it('an ordinary turn sent after a reopen is answered in place: one read for the reopen and none for the turn', async () => {
        listed = [
          { id: 'chats:c1', loc: 'chats:c1', title: 'First chat', scope: 'private' },
          { id: 'chats:c2', loc: 'chats:c2', title: 'Other chat', scope: 'private' },
        ];
        stub(() => json({ assistantMessage: 'fresh reply' }));
        await openNewChat();
        row('Other chat').click();
        await until(() => reads() === 1, 'the other chat read');
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        await idle();
        // Reads have landed since the chat was begun: each one moved the window generation and not the epoch, so the
        // two differ now. A turn fenced by the window generation would see itself as stale; one fenced by the epoch
        // (the component's) is in place. The test cannot read either counter; it is the reply landing in place, and
        // not a reload, that shows which one fences.
        const readsBefore = reads();
        await send('after the reopen');
        await until(() => text().includes('fresh reply'), 'the reply, in place');
        await idle();
        expect(reads() - readsBefore).toBe(0);
        expect(reads()).toBe(2);
        expect(turns()).toHaveLength(1);
        expect(text()).not.toContain('Your message is saved in this chat.');
        expect(box().value).toBe('');
      });

      it('a scroll-up page that lands while a turn is out does not fence it: the saved notice and the reload still show', async () => {
        resumeHasOlder = true;
        olderMessages = [{ role: 'user', content: 'an older line', seq: 0, createdAt: '2026-12-06T00:00:00Z' }];
        resumeMessages = (n) => (n >= 3 ? [BEFORE_SAVE_ROW, SAVED_ROW] : [BEFORE_SAVE_ROW]);
        await sendThenOpenOther();
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        await onlyTheTurnIsOut();
        scrollUp();
        await until(() => text().includes('an older line'), 'the older page');
        expect(olderReads()).toBe(1);
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => text().includes('the saved reply'), 'the reload rows');
        expect(text()).toContain('Your reply was saved here.');
        await idle();
        expect(reads()).toBe(3);
      });

      it('a reload that fails while the reopen read succeeds still says the reply is saved, and the reopen rows show', async () => {
        resumeFails = (n) => n === 3;
        await sendThenOpenOther();
        const releaseReopen = holdRead(2);
        row('First chat').click();
        await until(() => reads() === 2, 'the reopen read');
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => reads() === 3, 'the reload');
        await until(() => text().includes('Reload the page to see them.'), 'the refresh-failed line');
        expect(text()).toContain('Your reply was saved here.');
        releaseReopen();
        await idle();
        expect(text()).toContain('hello there');
        expect(text()).toContain('Your reply was saved here.');
        expect(reads()).toBe(3);
      });

      // Kills: dropping the `chatEpoch !== epoch` checks in `handlePartialTurn`. The reload read is out when the reader
      // leaves and comes back to the SAME chat id: a new epoch, whose own read has already shown the saved rows. The
      // old reload must then neither put its notice up nor reload again.
      it('a reload still out when the same chat is reopened shows no notice in the reopened chat', async () => {
        resumeMessages = (n) => (n >= 3 ? [BEFORE_SAVE_ROW, SAVED_ROW] : [BEFORE_SAVE_ROW]);
        await sendThenOpenOther();
        row('First chat').click();
        await until(() => reads() === 2 && text().includes('hello there'), 'the reopen read');
        const releaseReload = holdRead(3);
        await land(json({ partialTurn: true, error: 'Your reply was saved here.' }, 409));
        await until(() => reads() === 3, 'the reload, held');
        // leave and come back: epochs 2 and 3 of this chat id; read 5 answers with the saved rows
        row('Other chat').click();
        await until(() => reads() === 4, 'the other chat read');
        row('First chat').click();
        await until(() => reads() === 5 && text().includes('the saved reply'), 'the second reopen read');
        releaseReload();
        await idle();
        expect(text()).toContain('the saved reply');
        expect(text()).not.toContain('Your reply was saved here.');
        expect(reads()).toBe(5);
      });

      // What this pins is `appliedReadSeq` (a read applies only if no later-started read has applied), not the epoch fence:
      // it still passes with the epoch fence removed. It relies on `openNewChat()` making no resume read of its own, so
      // the held read of "Other chat" is read 1 and the one of "First chat" is read 2.
      it('two reads that answer out of order: the one that started earlier does not replace the later one\'s rows', async () => {
        const FIRST_ROW = { role: 'user', content: 'rows of the first chat', seq: 1, createdAt: '2026-12-07T00:00:00Z' };
        const OTHER_ROW = { role: 'user', content: 'rows of the other chat', seq: 1, createdAt: '2026-12-07T00:00:00Z' };
        listed = [
          { id: 'chats:c1', loc: 'chats:c1', title: 'First chat', scope: 'private' },
          { id: 'chats:c2', loc: 'chats:c2', title: 'Other chat', scope: 'private' },
        ];
        // The new chat is chats:c1 itself, so the readers open Other first (read 1, held), then First (read 2).
        resumeMessages = (n) => (n === 1 ? [OTHER_ROW] : [FIRST_ROW]);
        stub(() => json({ assistantMessage: 'unused' }));
        await openNewChat();
        const releaseOther = holdRead(1);
        row('Other chat').click();
        await until(() => reads() === 1, 'the other chat read');
        row('First chat').click();
        await until(() => text().includes('rows of the first chat'), 'the first chat rows');
        releaseOther();
        await idle();
        expect(text()).toContain('rows of the first chat');
        expect(text()).not.toContain('rows of the other chat');
      });
    });
  });

  it('a started chat keeps its AI config picker usable, and the turn sends the pick (server#6226)', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat({ aiChoices: CHOICES });
    const select = document.querySelector('select#agent-chat-ai-config') as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    expect(select.hasAttribute('aria-describedby')).toBe(false);
    expect(document.querySelector('[data-testid="ai-config-help"]')).toBeNull();
    select.value = CHOICES[CHOICES.length - 1].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    await send('hi');
    await until(() => turns().length === 1, 'the send');
    expect(turns()[0].aiConfigChoice).toBe(CHOICES[CHOICES.length - 1].value);
  });

  it('a chat the server cannot greet shows why, without telling the user to type', async () => {
    startAnswer = { welcomeError: "This chat can't run.", welcomeBlocked: true };
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    await until(() => text().includes("This chat can't run."), 'the reason');
    expect(text()).not.toMatch(/type below/i);
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
  });

  it('a welcome with no reply shows one hint, not the empty-chat line as well', async () => {
    startAnswer = { welcomeError: 'The AI returned no greeting.', welcomeBlocked: false };
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    await until(() => text().includes('Type below'), 'the hint');
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
  });

  // UX review on #3052 at 69632f59: our finished sentences are not an "underlying error".
  it('the greeting-failed notice is the reason and then what to do, with no wrapper around it', async () => {
    startAnswer = { welcomeError: "The AI didn't answer in time, and may still post a greeting.", welcomeBlocked: false };
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    const notice = () => document.querySelector('[data-testid="welcome-notice"]');
    await until(() => !!notice()?.textContent?.trim(), 'the notice');
    expect(notice()!.textContent?.trim()).toBe("The AI didn't answer in time, and may still post a greeting. Type below to start the chat.");
  });

  // Same review (WCAG 4.1.3): the region is in the page before the text is written into it, so it is announced.
  it('the welcome notice is written into an always-mounted status region', async () => {
    startAnswer = { welcomeError: "This chat can't run.", welcomeBlocked: true };
    stub(() => json({ assistantMessage: 'ok' }));
    const m = mountComponent(AgentChat, { agentId: 'a1', appId: 'app-1' }) as unknown as Mounted<Record<string, unknown>>;
    live.add(m);
    let release!: () => void;
    startGate = new Promise<void>((r) => { release = r; });
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/list'), 'the chat list');
    startNewChat();
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/start'), 'the start request, held pending');
    // The start answer is held: the region is already in the page, and empty, so the text arrives as a change.
    const region = document.querySelector('[role="status"][data-testid="welcome-notice"]');
    expect(region).not.toBeNull();
    expect(region!.textContent?.trim()).toBe('');
    release();
    await until(() => region!.textContent!.includes("This chat can't run."), 'the reason');
    expect(document.querySelector('[data-testid="welcome-notice"]')).toBe(region);
  });

  // portal#2994 delta B: the person's message won the race against the greeting, so there is no greeting and nothing
  // went wrong. The chat reloads to show the stored message; nothing is sent, nothing is announced, nothing prefilled.
  it('a superseded welcome shows no notice, reloads the chat, shows the stored message and sends nothing', async () => {
    startAnswer = { welcomeSuperseded: true };
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    await until(() => bodies.some((b) => b.url === '/api/agent-chat/resume') && text().includes('hello there'), 'the reload');
    expect(document.querySelector('[data-testid="welcome-notice"]')?.textContent?.trim() ?? '').toBe('');
    expect(document.querySelector('[data-testid="partial-turn-notice"]')?.textContent?.trim() ?? '').toBe('');
    expect(text()).not.toMatch(/type below|no greeting|couldn't|underlying/i);
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
    expect(box().value).toBe('');
    expect(box().disabled).toBe(false);
    expect(turns()).toEqual([]);
    expect(bodies.filter((b) => b.url === '/api/agent-chat/start')).toHaveLength(1);
  });

  it('a superseded welcome whose reload fails says the message is saved and to reload the page', async () => {
    startAnswer = { welcomeSuperseded: true };
    stub(() => json({ assistantMessage: 'ok' }));
    const base = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('/api/agent-chat/resume') ? json({ error: 'x' }, 500) : base(input, init)));
    await openNewChat();
    await until(() => (document.querySelector('[data-testid="partial-turn-notice"]')?.textContent ?? '').includes('Reload the page'), 'the notice');
    expect(turns()).toEqual([]);
  });

  // QA on #3052 at 69632f59 (F1): a send the server refuses clears the notice and rolls the bubble back, so the
  // empty chat must not then invite the same send.
  it('after a refused send in an empty chat, the reason is not followed by "send a message"', async () => {
    startAnswer = { welcomeError: "This chat can't run.", welcomeBlocked: true };
    stub(() => json({ error: "This chat can't run.", code: 'noServerConfig' }, 409));
    await openNewChat();
    await until(() => text().includes("This chat can't run."), 'the reason');
    await send('hi');
    await until(() => turns().length === 1 && box().value === 'hi' && !box().disabled, 'the refusal');
    expect(text()).toContain("This chat can't run.");
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
  });

  // UX review on #3052: a new chat can open empty (no greeting), so it says whose move it is, and only until then.
  it('a new chat with no messages says to send one; the line goes once a message is in', async () => {
    stub(() => json({ assistantMessage: 'ok' }));
    await openNewChat();
    expect(document.querySelector('[data-testid="chat-empty"]')?.textContent?.trim()).toBe('Send a message to start the chat.');
    await send('hi');
    await until(() => text().includes('ok'), 'the reply');
    expect(document.querySelector('[data-testid="chat-empty"]')).toBeNull();
  });
});
