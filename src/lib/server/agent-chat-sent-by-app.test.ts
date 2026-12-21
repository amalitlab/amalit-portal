import { describe, expect, it, vi } from 'vitest';
import { loadAgentChatPage } from '$lib/server/agent-chat';
import { CHAT_HISTORY_QUERY, CHAT_SENT_BY_APP_NAME_QUERY } from '$lib/server/queries';

/** portal#3533: the mark an App leaves on a message it sent for a person, resolved through the viewer's own session. */

const row = (seq: number, sentByApp: { appId: string; forUserId: string } | null) => ({
  role: 'user',
  content: `m${seq}`,
  seq,
  createdAt: '2026-12-21T00:00:00.000Z',
  sentByApp,
});

/** A client answering the history read and each `app(ref:)` name read from `apps`; an absent id answers `app: null`, `'throw'` refuses. */
function client(history: unknown[], apps: Record<string, string | 'throw'> = {}) {
  const request = vi.fn(async (doc: string, vars?: Record<string, unknown>) => {
    if (doc === CHAT_HISTORY_QUERY) return { chatHistory: history };
    if (doc === CHAT_SENT_BY_APP_NAME_QUERY) {
      const found = apps[String(vars?.ref)];
      if (found === 'throw') throw new Error('Forbidden');
      return { app: found === undefined ? null : { id: vars?.ref, name: found } };
    }
    throw new Error('unexpected document');
  });
  return { request, asClient: { request } as unknown as Parameters<typeof loadAgentChatPage>[0] };
}

describe('the history read selects the mark', () => {
  it('asks for sentByApp { appId forUserId } and nothing more of it', () => {
    expect(CHAT_HISTORY_QUERY).toMatch(/sentByApp\s*\{\s*appId\s+forUserId\s*\}/);
  });
  it('reads the App name with the name field only', () => {
    expect(CHAT_SENT_BY_APP_NAME_QUERY).toMatch(/app\(ref: \$ref\)\s*\{\s*name\s*\}/);
  });
});

describe('loadAgentChatPage marks the messages an App sent', () => {
  it('names the App and says it was for the viewer', async () => {
    const c = client([row(1, { appId: 'a1', forUserId: 'u1' })], { a1: 'Helper' });
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    expect(page.messages[0].sentByApp).toEqual({ appName: 'Helper', forYou: true });
  });

  it('says it was for someone else when the person is another', async () => {
    const c = client([row(1, { appId: 'a1', forUserId: 'u2' })], { a1: 'Helper' });
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    expect(page.messages[0].sentByApp).toEqual({ appName: 'Helper', forYou: false });
  });

  it('leaves a message with no mark exactly as it was', async () => {
    const c = client([row(1, null)]);
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    expect(page.messages[0].sentByApp ?? null).toBeNull();
    expect(c.request).toHaveBeenCalledTimes(1);
  });

  it('reads each distinct App once, through the one name query', async () => {
    const c = client(
      [row(1, { appId: 'a1', forUserId: 'u1' }), row(2, { appId: 'a1', forUserId: 'u2' }), row(3, { appId: 'a2', forUserId: 'u1' })],
      { a1: 'One', a2: 'Two' },
    );
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    const nameReads = c.request.mock.calls.filter(([d]) => d === CHAT_SENT_BY_APP_NAME_QUERY);
    expect(nameReads.map(([, v]) => v)).toEqual([{ ref: 'a1' }, { ref: 'a2' }]);
    expect(page.messages.map((m) => m.sentByApp?.appName)).toEqual(['One', 'One', 'Two']);
  });

  it.each([
    ['an App the viewer cannot read (null)', {}],
    ['a refused read', { a1: 'throw' as const }],
  ])('gives no name for %s, and no id', async (_label, apps) => {
    const c = client([row(1, { appId: 'a1', forUserId: 'u1' })], apps);
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    expect(page.messages[0].sentByApp).toEqual({ appName: null, forYou: true });
    expect(JSON.stringify(page)).not.toContain('a1');
  });

  it('never sends the person or the App id to the browser', async () => {
    const c = client([row(1, { appId: 'a1', forUserId: 'u-secret' })], { a1: 'Helper' });
    const out = JSON.stringify(await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1'));
    expect(out).not.toContain('u-secret');
    expect(out).not.toContain('forUserId');
    expect(out).not.toContain('appId');
  });

  it('is not for the viewer when the viewer is unknown', async () => {
    const c = client([row(1, { appId: 'a1', forUserId: 'u1' })], { a1: 'Helper' });
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, null);
    expect(page.messages[0].sentByApp).toEqual({ appName: 'Helper', forYou: false });
  });

  it('treats a mark that is not an object with string ids as no mark', async () => {
    const c = client([row(1, 'x' as never), row(2, { appId: 5, forUserId: 'u1' } as never)]);
    const page = await loadAgentChatPage(c.asClient, 'chat', null, 100, 'u1');
    expect(page.messages.map((m) => m.sentByApp ?? null)).toEqual([null, null]);
  });
});
