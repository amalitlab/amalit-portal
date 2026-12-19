/**
 * portal#3471: the start post's focus bookkeeping ends on every way a post can finish, and the focus cases the
 * blind review of #3466 found missing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import { submitEnhancedDeferred, submitEnhancedWithRawResult, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import ConversationInfoPanel from './ConversationInfoPanel.svelte';
import { conversationEntryConditionDefaults, conversationEntryConditionSchema } from '$lib/flow/conversation-entry-condition-form';
import { conversationGoalsDefaults, conversationGoalsSchema } from '$lib/flow/conversation-goals-form';
import { addStageDefaults, addStageSchema } from '$lib/flow/conversation-add-stage-form';
import type { StartPostFocus } from './startPostFocus';

// Every tracker the panel makes, so a test can read whether a post is still pending after it ended.
const trackers = vi.hoisted(() => [] as StartPostFocus[]);
// How many times the panel's own onSubmit began a post, so a test can tell "ended by onError" from "never began".
const begun = vi.hoisted(() => ({ count: 0 }));
vi.mock('./startPostFocus', async (original) => {
  const real = await original<typeof import('./startPostFocus')>();
  return {
    ...real,
    createStartPostFocus: () => {
      const t = real.createStartPostFocus();
      const begin = t.begin.bind(t);
      t.begin = ((...args: Parameters<typeof begin>) => { begun.count += 1; return begin(...args); }) as typeof t.begin;
      trackers.push(t);
      return t;
    },
  };
});

// portal#3484: a second `onSubmit` hook, handed to superforms' `enhance` as an extra enhance event, that a test can make throw.
// Superforms runs it after the panel's own `onSubmit` has begun the post, and reaches `onError` without an `onResult`.
const throwingSubmitHook = vi.hoisted(() => ({ throws: null as Error | null }));
vi.mock('sveltekit-superforms', async (original) => {
  const real = await original<typeof import('sveltekit-superforms')>();
  return {
    ...real,
    superForm: ((...args: Parameters<typeof real.superForm>) => {
      const form = real.superForm(...args);
      // Typed loosely on purpose: the wrapper only adds one event to the real enhance and must not restate its signature.
      // The hook is registered when the form mounts and throws only while a test has armed it, so it is inert for every other test.
      const enhance = ((el: HTMLFormElement, events?: Record<string, unknown>) => form.enhance(el, {
        ...events,
        onSubmit: (input: unknown) => {
          (events?.onSubmit as ((i: unknown) => void) | undefined)?.(input);
          if (throwingSubmitHook.throws) throw throwingSubmitHook.throws;
        },
      } as never)) as typeof form.enhance;
      return { ...form, enhance };
    }) as typeof real.superForm,
  };
});

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  trackers.length = 0;
  begun.count = 0;
  throwingSubmitHook.throws = null;
});

const stored = { '==': [{ var: 'memory.a' }, 1] };

async function open(memoryId = 'mem-1') {
  const loc = 'conversations:demo';
  const conversation = { id: 'c1', loc, label: 'Demo', isSetup: false, isFallback: false, entryCondition: stored, goalDescriptions: [], goalSignals: [], stages: [] };
  const props = {
    conversation,
    goalsForm: await superValidate(conversationGoalsDefaults({ loc, goalDescriptions: [], goalSignals: [] }, 'mem-1'), zod4(conversationGoalsSchema), { errors: false }),
    goalsSaved: null, goalsError: null,
    addStageForm: await superValidate(addStageDefaults({ loc }, 'mem-1'), zod4(addStageSchema), { errors: false }),
    addStageSaved: null, addStageError: null,
    startConditionForm: await superValidate(conversationEntryConditionDefaults({ loc, entryCondition: stored }, memoryId), zod4(conversationEntryConditionSchema), { errors: false, id: 'conversationEntryCondition' }),
    startConditionSaved: null, startConditionError: null,
    publishState: 'unknown', onClose: () => {}, onSelectNode: () => {},
  };
  mounted = mountComponent(ConversationInfoPanel as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  const t = mounted.target;
  return {
    t,
    form: t.querySelector<HTMLFormElement>('form[action="?/updateEntryCondition"]')!,
    save: t.querySelector<HTMLButtonElement>('button[value="save"]')!,
    clear: t.querySelector<HTMLButtonElement>('button[value="clear"]')!,
  };
}

const posted = (intent: string, type: 'success' | 'error', text: string) => ({ id: 'conversationEntryCondition', valid: type === 'success', errors: {}, posted: true, data: { systemMemoryId: 'mem-1', convLoc: 'conversations:demo', condition: JSON.stringify(stored), intent }, message: { type, text } });
const okResult = (intent: string) => ({ type: 'success' as const, status: 200, data: { form: posted(intent, 'success', 'Done.') } });
const refusedResult = (intent: string) => ({ type: 'failure' as const, status: 400, data: { form: posted(intent, 'error', 'Refused.') } });

describe('every exit path ends the start post (portal#3471 item 1)', () => {
  it('is pending while the post is in flight, so the checks below can see it end', async () => {
    const { form } = await open();
    const { finish } = await submitEnhancedDeferred(form);
    expect(trackers.at(-1)!.pending).toBe(true);
    await finish(okResult('save'));
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });

  it.each([
    ['an answered failure', (f: HTMLFormElement) => submitEnhancedWithResult(f, refusedResult('save'))],
    ['a post that got no answer (an error)', (f: HTMLFormElement) => submitEnhancedWithRawResult(f, { type: 'error', error: new Error('offline') })],
    ['a redirect', (f: HTMLFormElement) => submitEnhancedWithRawResult(f, { type: 'redirect', status: 303, location: '/signin' })],
  ])('ends on %s', async (_name, post) => {
    const { form } = await open();
    await post(form);
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });

  it('ends the post when a later onSubmit hook throws (onError, no onResult)', async () => {
    const { form } = await open();
    throwingSubmitHook.throws = new Error('a hook failed');
    const failure = await submitEnhancedDeferred(form).then(() => null, (e: unknown) => e);
    await vi.waitFor(() => expect(trackers.at(-1)!.pending).toBe(false));
    // The post began (the panel's own onSubmit ran before the hook threw), so the end above is onError's, not "never began".
    expect(begun.count).toBe(1);
    // Whatever superforms surfaced for the throw is the hook's own error, not an unrelated failure.
    if (failure) expect((failure as Error).message).toBe('a hook failed');
  });

  it('a submit superforms would cancel for invalid data still posts, and the answer ends it: the form is novalidate', async () => {
    // No system memory id would fail the schema. The form is novalidate, so superforms skips client validation:
    // onSubmit and the post always go through together, and no cancelled submit can strand the post.
    const { form } = await open('');
    let cancelled = false;
    const { finish } = await submitEnhancedDeferred(form, { onCancel: () => { cancelled = true; } });
    // Without `novalidate` superforms cancels here (the id is empty) and kit would send nothing; the stub still runs the handler, so this is the pin.
    expect(cancelled).toBe(false);
    expect(trackers.at(-1)!.pending).toBe(true);
    await finish(refusedResult('save'));
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });

  it('ends on a success that carries no form, which gives onUpdated nothing to run on', async () => {
    const { form } = await open();
    // Superforms refuses a success with no form after onResult ran, so the stub's call rejects; assert that exact refusal
    // (not any error), so a helper failure is not swallowed along with it (portal#3488 item 4).
    const refusal = await submitEnhancedWithRawResult(form, { type: 'success', status: 200, data: {} }).then(() => null, (e: unknown) => e);
    expect((refusal as Error | null)?.message).toMatch(/No form data returned/);
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });
});

describe('a confirmed Clear (portal#3471 items 2 and 4)', () => {
  it('with no recorded focus sends focus to Save, as Safari and Firefox on macOS leave it when a button is clicked', async () => {
    const { form, clear, save } = await open();
    // Nothing holds focus: the click focused no button.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await submitEnhancedWithResult(form, okResult('clear'), { submitter: clear });
    await tick(5);
    expect(document.activeElement).toBe(save);
  });

  it('with focus moved elsewhere during the post leaves it there', async () => {
    const { form, clear } = await open();
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    try {
      clear.focus();
      const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
      elsewhere.focus();
      await finish(okResult('clear'));
      await tick(5);
      expect(document.activeElement).toBe(elsewhere);
    } finally { elsewhere.remove(); }
  });
});

describe('a refused Clear (portal#3471 item 4)', () => {
  it('leaves focus on Clear when nothing moved it', async () => {
    const { form, clear } = await open();
    clear.focus();
    const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
    await finish(refusedResult('clear'));
    await tick(5);
    expect(document.activeElement).toBe(clear);
  });
});

// portal#3497: a post that got no answer ends in superforms' onError, and kit's applyAction (run after it) drops
// focus to <body>. The reader pressed Save or Clear and is still looking at it, so focus has to be there afterwards.
describe('an unconfirmed post leaves focus on the pressed button (portal#3497)', () => {
  const offline = { type: 'error' as const, error: new Error('offline') };
  // The hand-back waits for kit's applyAction, which runs after onError, so it is a timer, not a microtask.
  const settle = () => wait(10);

  it.each([['Clear', 'clear' as const], ['Save', 'save' as const]])('stays on %s', async (_name, which) => {
    const ui = await open();
    const button = ui[which];
    button.focus();
    expect(document.activeElement).toBe(button);
    await submitEnhancedWithRawResult(ui.form, offline);
    await settle();
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it('goes to the button that was pressed, not the one that held focus before the click', async () => {
    const { form, clear, save } = await open();
    save.focus();
    const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
    clear.focus();
    await finish(offline as never);
    await settle();
    expect(document.activeElement).toBe(clear);
  });

  it('leaves focus where the reader moved it during the post', async () => {
    const { form, clear } = await open();
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    try {
      clear.focus();
      const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
      elsewhere.focus();
      await finish(offline as never);
      await settle();
      expect(document.activeElement).toBe(elsewhere);
    } finally { elsewhere.remove(); }
  });

  it('does not take focus from an element that holds it by the time kit has finished', async () => {
    const { form, clear } = await open();
    const other = document.createElement('button');
    document.body.appendChild(other);
    try {
      clear.focus();
      const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
      await finish(offline as never);
      // Kit has put focus on body; before the hand-back runs, the reader (or a script) lands on another control.
      other.focus();
      await settle();
      expect(document.activeElement).toBe(other);
    } finally { other.remove(); }
  });

  it('hands focus back when a later onSubmit hook throws, which reaches onError with no onResult', async () => {
    const { form, clear } = await open();
    clear.focus();
    throwingSubmitHook.throws = new Error('a hook failed');
    await submitEnhancedDeferred(form, { submitter: clear }).then(() => null, () => null);
    await settle();
    expect(document.activeElement).toBe(clear);
  });

  it('does nothing when no focus was in the form at submit', async () => {
    const { form } = await open();
    (document.activeElement as HTMLElement | null)?.blur();
    const spies = [...form.querySelectorAll('button')].map((b) => vi.spyOn(b, 'focus'));
    await submitEnhancedWithRawResult(form, offline);
    await settle();
    expect(document.activeElement).toBe(document.body);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });

  it('cancels the pending hand-back when the panel is gone', async () => {
    const { form, clear } = await open();
    clear.focus();
    const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
    const set = vi.spyOn(globalThis, 'setTimeout');
    const cleared = vi.spyOn(globalThis, 'clearTimeout');
    try {
      await finish(offline as never);
      const pending = set.mock.results.map((r) => r.value);
      mounted?.unmount();
      mounted = undefined;
      // A timer was pending, and the panel's teardown cleared that one (a detached button alone would hide a missing clear).
      expect(cleared.mock.calls.some(([id]) => pending.includes(id))).toBe(true);
    } finally { set.mockRestore(); cleared.mockRestore(); }
  });

  it('leaves a redirect alone: the page is going elsewhere', async () => {
    const { form, clear } = await open();
    clear.focus();
    const { finish } = await submitEnhancedDeferred(form, { submitter: clear });
    // Kit has left focus on <body> by the time a hand-back would run, so only the redirect rule can stop it.
    clear.blur();
    const spy = vi.spyOn(clear, 'focus');
    await (finish as unknown as (r: unknown) => Promise<void>)({ type: 'redirect', status: 303, location: '/signin' });
    await settle();
    expect(spy).not.toHaveBeenCalled();
  });

  it('drops a hand-back still waiting when the reader presses again', async () => {
    const { form, clear, save } = await open();
    clear.focus();
    const first = await submitEnhancedDeferred(form, { submitter: clear });
    await first.finish(offline as never);
    // The second press lands before the first hand-back ran; the first must not move focus afterwards.
    save.focus();
    const spy = vi.spyOn(clear, 'focus');
    const second = await submitEnhancedDeferred(form, { submitter: save });
    save.blur();
    await settle();
    expect(spy).not.toHaveBeenCalled();
    await second.finish(okResult('save'));
  });
});

describe('the cancel paths that no result follows (portal#3488 item 3)', () => {
  it('a second press while one post is in flight is prevented before onSubmit, so it begins nothing and the first still ends', async () => {
    const { form } = await open();
    const first = await submitEnhancedDeferred(form);
    expect(begun.count).toBe(1);
    // superForm's default multipleSubmits is 'prevent': it cancels the second press before any onSubmit hook runs.
    let cancelled = false;
    await submitEnhancedDeferred(form, { onCancel: () => { cancelled = true; } });
    expect(cancelled).toBe(true);
    expect(begun.count).toBe(1);
    expect(trackers.at(-1)!.pending).toBe(true);
    await first.finish(okResult('save'));
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });
});
