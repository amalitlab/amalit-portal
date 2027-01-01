/**
 * S7 (portal#2064): the "Start" section of the conversation panel — the start
 * rule, entry-condition builder, publish note (B5) and its scope guard (Q15).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhancedDeferred, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import ConversationInfoPanel from './ConversationInfoPanel.svelte';
import { conversationEntryConditionDefaults, conversationEntryConditionSchema } from '$lib/flow/conversation-entry-condition-form';
import { conversationGoalsDefaults, conversationGoalsSchema } from '$lib/flow/conversation-goals-form';
import { addStageDefaults, addStageSchema } from '$lib/flow/conversation-add-stage-form';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
});

type Over = Partial<{
  isSetup: boolean; isFallback: boolean; entryCondition: unknown; publishState: 'yes' | 'no' | 'unknown';
}>;

async function open(over: Over = {}) {
  const loc = 'conversations:demo';
  const entryCondition = 'entryCondition' in over ? over.entryCondition : null;
  const conversation = {
    id: 'c1', loc, label: 'Demo', isSetup: over.isSetup ?? false, isFallback: over.isFallback ?? false,
    entryCondition, goalDescriptions: [], goalSignals: [], stages: [],
  };
  const props = {
    conversation,
    goalsForm: await superValidate(conversationGoalsDefaults({ loc, goalDescriptions: [], goalSignals: [] }, 'mem-1'), zod4(conversationGoalsSchema), { errors: false }),
    goalsSaved: null, goalsError: null,
    addStageForm: await superValidate(addStageDefaults({ loc }, 'mem-1'), zod4(addStageSchema), { errors: false }),
    addStageSaved: null, addStageError: null,
    startConditionForm: await superValidate(conversationEntryConditionDefaults({ loc, entryCondition }, 'mem-1'), zod4(conversationEntryConditionSchema), { errors: false, id: 'conversationEntryCondition' }),
    startConditionSaved: null, startConditionError: null,
    publishState: over.publishState ?? 'unknown',
    onClose: () => {}, onSelectNode: () => {},
  };
  mounted = mountComponent(ConversationInfoPanel as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  return mounted.target;
}

const move = (t: HTMLElement, label: string) =>
  t.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);

// portal#3056 items 2-4, hrn:node:hadronmemory.com:specs:cor:cht:020:02: there is no author-set start order.
const RULE =
  'A new chat opens in the conversation whose condition holds. If several hold, the first by URN opens, compared character by character, so chat-10 comes before chat-2. A conversation with no condition always counts.';
// The last sentence of the note, said once: per conversation for setup and fallback with a condition (portal#3434).
const NONE_HOLDS = 'If none holds, the setup conversation opens. The fallback opens that way only when there is no setup conversation.';
const NONE_HOLDS_SETUP = "If no conversation's condition holds, a new chat opens here anyway.";
const NONE_HOLDS_FALLBACK = "If no conversation's condition holds, the setup conversation opens. This one opens only if there is no setup conversation.";
const held = { '==': [{ var: 'memory.a' }, 1] };
const noteText = (t: HTMLElement) => t.querySelector('[data-testid="start-rule"]')?.textContent?.replace(/\s+/g, ' ').trim();

describe('Start section', () => {
  const kinds: Array<[string, Over]> = [
    ['ordinary', {}],
    ['setup', { isSetup: true }],
    ['fallback', { isFallback: true }],
  ];

  it.each(kinds)('shows the builder, and no start order, for a %s conversation', async (_k, flag) => {
    const t = await open(flag);
    expect(t.querySelector('#convStartHeading')?.textContent).toContain('Start');
    expect(t.textContent).toContain('Starts a chat when:');
    expect(t.querySelector('button[value="save"]')).not.toBeNull();
    expect(t.textContent).not.toContain('Start order');
    expect(t.textContent).not.toContain('Only conversation');
    expect(t.querySelector('form[action="?/moveConversation"]')).toBeNull();
    expect(move(t, 'Move earlier')).toBeNull();
    expect(move(t, 'Move later')).toBeNull();
  });

  it.each<[string, Over, string]>([
    ['ordinary without a condition', {}, NONE_HOLDS],
    ['ordinary with a condition', { entryCondition: held }, NONE_HOLDS],
    ['setup without a condition', { isSetup: true }, NONE_HOLDS],
    ['setup with a condition', { isSetup: true, entryCondition: held }, NONE_HOLDS_SETUP],
    ['fallback without a condition', { isFallback: true }, NONE_HOLDS],
    ['fallback with a condition', { isFallback: true, entryCondition: held }, NONE_HOLDS_FALLBACK],
  ])('states the start rule once, inside the Start section: %s', async (_k, over, last) => {
    const t = await open(over);
    const section = t.querySelector('section[aria-labelledby="convStartHeading"]')!;
    expect(section.querySelector('[data-testid="start-rule"]')).not.toBeNull();
    expect(noteText(t)).toBe(`${RULE} ${last}`);
    expect(t.textContent!.split('A new chat opens in the conversation').length - 1).toBe(1);
    expect(t.textContent!.match(/If (none holds|no conversation's condition holds)/g)).toHaveLength(1);
    // Never "setup, then fallback": the fallback is not a second step after setup.
    expect(t.textContent).not.toContain('then the fallback');
  });

  it.each<[string, Over]>([['setup', { isSetup: true }], ['fallback', { isFallback: true }]])(
    'draws no rule under Start on a %s conversation, which has no goals form to separate', async (_k, flag) => {
      const section = (await open(flag)).querySelector('section[aria-labelledby="convStartHeading"]')!;
      expect(section.className.split(/\s+/)).not.toContain('border-b');
    });

  it('keeps the rule between Start and goals on an ordinary conversation', async () => {
    const section = (await open()).querySelector('section[aria-labelledby="convStartHeading"]')!;
    expect(section.className.split(/\s+/)).toContain('border-b');
  });

  it.each([['setup', { isSetup: true }], ['fallback', { isFallback: true }]])('shows a stored condition, and Clear, for a %s conversation', async (_k, flag) => {
    const t = await open({ ...flag, entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    expect(t.querySelector('button[value="clear"]')?.textContent).toContain('Clear');
    expect(t.textContent).not.toContain('No condition: this conversation always counts');
  });

  it.each([['setup', { isSetup: true }], ['fallback', { isFallback: true }]])('offers a %s conversation only memory and agent facts', async (_k, flag) => {
    const t = await open({ ...flag, entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    const options = [...t.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value);
    expect(options.length).toBeGreaterThan(0);
    expect(options.filter((v) => v.startsWith('chat.') || v.startsWith('message.'))).toEqual([]);
  });

  // portal#3751: the chatbot's value words that exist before a chat does are offered; channel is not.
  it.each([['ordinary', {}], ['setup', { isSetup: true }], ['fallback', { isFallback: true }]])('offers a %s conversation app., task. and user. values and never channel.', async (_k, flag) => {
    const t = await open({ ...flag, entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    const options = [...t.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual(expect.arrayContaining(['app.', 'task.', 'user.']));
    expect(options.filter((v) => v.startsWith('channel.'))).toEqual([]);
  });
});

describe('entry condition', () => {
  it('leads with "Starts a chat when:" and says the conversation always counts when none is set', async () => {
    const t = await open();
    expect(t.textContent).toContain('Starts a chat when:');
    expect(t.textContent).toContain('No condition: this conversation always counts');
    expect(t.querySelector('button[value="clear"]')).toBeNull();
  });

  it('offers Save, and Clear only once a condition is stored', async () => {
    const t = await open({ entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    expect(t.querySelector('button[value="save"]')?.textContent).toContain('Save');
    expect(t.querySelector('button[value="clear"]')?.textContent).toContain('Clear');
  });

  // portal#2091, hrn:node:hadronmemory.com:specs:cor:brd:010:01: Clear gets a hover and pressed background on
  // the neutral ramp for both themes, never the warm accent (reserved for the
  // call to action, which is Save).
  it('gives Clear a neutral hover and pressed background in both themes', async () => {
    const t = await open({ entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    const cls = (t.querySelector('button[value="clear"]') as HTMLElement).className.split(/\s+/);
    for (const c of ['not-aria-disabled:hover:bg-zinc-100', 'not-aria-disabled:active:bg-zinc-200', 'dark:not-aria-disabled:hover:bg-zinc-800', 'dark:not-aria-disabled:active:bg-zinc-700']) {
      expect(cls).toContain(c);
    }
    expect(cls.filter((c) => /(^|:)(hover|active):bg-/.test(c) && !/zinc|neutral|gray/.test(c))).toEqual([]);
    expect(cls.join(' ')).not.toMatch(/orange|amber|fb8500/);
  });

  it('offers no chat.* or message.data.* variable in the builder', async () => {
    const t = await open({ entryCondition: { '==': [{ var: 'memory.a' }, 1] } });
    const options = [...t.querySelectorAll('datalist option')].map((o) => (o as HTMLOptionElement).value);
    expect(options.length).toBeGreaterThan(0);
    expect(options.filter((v) => v.startsWith('chat.') || v.startsWith('message.'))).toEqual([]);
    expect(options).toContain('agent.config.confidence_threshold');
  });

  it('shows a condition the builder cannot represent read-only and posts it back unchanged', async () => {
    const odd = { '+': [1, 2] };
    const t = await open({ entryCondition: odd });
    expect(t.textContent).toContain("can't edit");
    await tick(3);
    expect(JSON.parse(t.querySelector<HTMLInputElement>('input[name="condition"]')!.value)).toEqual(odd);
  });
});

describe('publish note (B5)', () => {
  it('says new chats keep the published version only when one is known to exist', async () => {
    const t = await open({ publishState: 'yes' });
    expect(t.textContent).toContain('New chats keep using the published version until you publish again.');
  });

  it('says nothing for an Agent known to have no published version', async () => {
    const t = await open({ publishState: 'no' });
    expect(t.textContent).not.toMatch(/publish/i);
  });

  it('is conditional when the portal does not know, and never promises "after you publish"', async () => {
    const t = await open({ publishState: 'unknown' });
    expect(t.textContent).toContain('If this Agent has a published version');
    for (const state of ['yes', 'unknown'] as const) {
      mounted?.unmount();
      expect((await open({ publishState: state })).textContent).not.toMatch(/after you publish/i);
    }
  });
});

describe('results the server answers with', () => {
  const stored = { '==': [{ var: 'memory.a' }, 1] };

  // portal#3433: a disabled button drops focus to <body>, so Save and Clear use
  // aria-disabled while a post is in flight, as the order buttons do.
  const okResult = (intent: string, text: string) => ({ type: 'success' as const, status: 200, data: { form: { id: 'conversationEntryCondition', valid: true, errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent }, message: { type: 'success', text } } } });

  it('keeps focus on Save after a Save from the keyboard, and never disables it', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    save.focus();
    const { finish } = await submitEnhancedDeferred(form);
    await tick(3);
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(save);
    await finish(okResult('save', 'Saved.'));
    await tick(5);
    expect(document.activeElement).toBe(save);
    expect(save.getAttribute('aria-disabled')).toBeNull();
  });

  it('swallows a second click on Save and on Clear while a post is in flight', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const { finish } = await submitEnhancedDeferred(form);
    await tick(3);
    for (const v of ['save', 'clear']) {
      const btn = t.querySelector<HTMLButtonElement>(`button[value="${v}"]`)!;
      expect(btn.disabled).toBe(false);
      expect(btn.getAttribute('aria-disabled')).toBe('true');
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      btn.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
    }
    await finish(okResult('save', 'Saved.'));
  });

  it('leaves focus where the reader moved it while the post was in flight', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    try {
      save.focus();
      const { finish } = await submitEnhancedDeferred(form);
      elsewhere.focus();
      await finish(okResult('save', 'Saved.'));
      await tick(5);
      // Kit's reset blurs whatever holds focus; the reader's own target gets it back, and Save does not take it.
      expect(document.activeElement).toBe(elsewhere);
    } finally { elsewhere.remove(); }
  });

  it('does not take focus when the post started outside the form', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    // portal#3449 item 5: the post starts from a focused control OUTSIDE the form, then the reader
    // focuses nothing; recording any focused element at submit would hand focus back to it.
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    try {
      outside.focus();
      expect(document.activeElement).toBe(outside);
      const { finish } = await submitEnhancedDeferred(form);
      outside.blur();
      await finish(okResult('save', 'Saved.'));
      await tick(5);
      expect(document.activeElement).toBe(document.body);
    } finally { outside.remove(); }
  });

  it('hands focus back without scrolling the page (portal#3449 item 1)', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    save.focus();
    const { finish } = await submitEnhancedDeferred(form);
    const spy = vi.spyOn(save, 'focus');
    try {
      await finish(okResult('save', 'Saved.'));
      await tick(5);
      expect(spy).toHaveBeenCalledWith({ preventScroll: true });
    } finally { spy.mockRestore(); }
  });

  it('a control outside the form that is removed during the post does not send focus to Save (portal#3449 item 2)', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    try {
      save.focus();
      const { finish } = await submitEnhancedDeferred(form);
      elsewhere.focus();
      elsewhere.remove();
      await finish(okResult('save', 'Saved.'));
      await tick(5);
      expect(document.activeElement).not.toBe(save);
    } finally { elsewhere.remove(); }
  });

  it('a control inside the form that is removed during the post still sends focus to Save (portal#3449 item 2)', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    const inside = document.createElement('button');
    inside.type = 'button';
    form.appendChild(inside);
    save.focus();
    const { finish } = await submitEnhancedDeferred(form);
    inside.focus();
    inside.remove();
    await finish(okResult('save', 'Saved.'));
    await tick(5);
    expect(document.activeElement).toBe(save);
  });

  it('Save pressed, then focus moved to Clear during the post: focus stays on Clear (portal#3449 item 3)', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    const clear = t.querySelector<HTMLButtonElement>('button[value="clear"]')!;
    save.focus();
    const { finish } = await submitEnhancedDeferred(form, { submitter: save });
    clear.focus();
    await finish(okResult('save', 'Saved.'));
    await tick(5);
    expect(document.activeElement).toBe(clear);
  });

  it('Clear is blocked while a post is in flight: no hover or pressed styling, a not-allowed pointer (portal#3449 item 4)', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const clear = t.querySelector<HTMLButtonElement>('button[value="clear"]')!;
    const classes = clear.className.split(/\s+/);
    expect(classes).toContain('aria-disabled:cursor-not-allowed');
    // jsdom cannot evaluate :hover, so pin the spelling: every hover and active class is gated on not being blocked.
    const interactive = classes.filter((c) => /(^|:)(hover|active):/.test(c));
    expect(interactive.length).toBeGreaterThan(0);
    for (const c of interactive) expect(c).toMatch(/not-aria-disabled:/);
    // The styles only matter while the button reports blocked.
    expect(clear.getAttribute('aria-disabled')).toBeNull();
    const { finish } = await submitEnhancedDeferred(form);
    await tick(3);
    expect(clear.getAttribute('aria-disabled')).toBe('true');
    await finish(okResult('save', 'Saved.'));
    await tick(5);
    expect(clear.getAttribute('aria-disabled')).toBeNull();
  });

  it('a refused save returns focus to the field the reader is using, not to Save', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const save = t.querySelector<HTMLButtonElement>('button[value="save"]')!;
    const field = [...form.querySelectorAll<HTMLElement>('select, input:not([type="hidden"]), textarea, button')].find((el) => el !== save && !(el as HTMLButtonElement).value?.match(/^(save|clear)$/));
    expect(field).toBeTruthy();
    save.focus();
    const { finish } = await submitEnhancedDeferred(form);
    field!.focus();
    await finish({ type: 'failure', status: 400, data: { form: { id: 'conversationEntryCondition', valid: false, errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent: 'save' }, message: { type: 'error', text: 'Refused.' } } } });
    await tick(5);
    expect(document.activeElement).toBe(field);
  });

  it('a refused Clear leaves focus on Clear, so the next Enter does not save', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const clear = t.querySelector<HTMLButtonElement>('button[value="clear"]')!;
    clear.focus();
    await submitEnhancedWithResult(form, { type: 'failure', status: 400, data: { form: { id: 'conversationEntryCondition', valid: false, errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent: 'clear' }, message: { type: 'error', text: 'Refused.' } } } });
    await tick(5);
    expect(document.activeElement).toBe(clear);
  });

  it('moves focus to Save when a confirmed Clear removes the Clear button', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const clear = t.querySelector<HTMLButtonElement>('button[value="clear"]')!;
    clear.focus();
    await submitEnhancedWithResult(form, okResult('clear', 'Cleared.'), { submitter: clear });
    await tick(5);
    expect(document.activeElement).toBe(t.querySelector('button[value="save"]'));
  });

  it('a confirmed Clear empties the builder so the next Save cannot restore the old condition', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const input = () => t.querySelector<HTMLInputElement>('input[name="condition"]')!;
    expect(JSON.parse(input().value)).toEqual(stored);
    const posted = { id: 'conversationEntryCondition', valid: true, errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent: 'clear' }, message: { type: 'success', text: 'Cleared.' } };
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } });
    await tick(5);
    expect(JSON.parse(input().value)).toBeNull();
  });

  it('a Save result leaves the edited condition in place', async () => {
    const t = await open({ entryCondition: stored });
    const form = t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!;
    const posted = { id: 'conversationEntryCondition', valid: true, errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent: 'save' }, message: { type: 'success', text: 'Saved.' } };
    await submitEnhancedWithResult(form, { type: 'success', status: 200, data: { form: posted } });
    await tick(5);
    expect(JSON.parse(t.querySelector<HTMLInputElement>('input[name="condition"]')!.value)).toEqual(stored);
  });
});
