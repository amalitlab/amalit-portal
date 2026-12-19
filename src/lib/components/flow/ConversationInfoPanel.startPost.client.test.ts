/**
 * portal#3471: the start post's focus bookkeeping ends on every way a post can finish, and the focus cases the
 * blind review of #3466 found missing.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhancedDeferred, submitEnhancedWithRawResult, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import ConversationInfoPanel from './ConversationInfoPanel.svelte';
import { conversationEntryConditionDefaults, conversationEntryConditionSchema } from '$lib/flow/conversation-entry-condition-form';
import { conversationGoalsDefaults, conversationGoalsSchema } from '$lib/flow/conversation-goals-form';
import { addStageDefaults, addStageSchema } from '$lib/flow/conversation-add-stage-form';
import type { StartPostFocus } from './startPostFocus';

// Every tracker the panel makes, so a test can read whether a post is still pending after it ended.
const trackers = vi.hoisted(() => [] as StartPostFocus[]);
vi.mock('./startPostFocus', async (original) => {
  const real = await original<typeof import('./startPostFocus')>();
  return { ...real, createStartPostFocus: () => { const t = real.createStartPostFocus(); trackers.push(t); return t; } };
});

// portal#3484: a second `onSubmit` hook, handed to superforms' `enhance` as an extra enhance event, that a test can make throw.
// Superforms runs it after the panel's own `onSubmit` has begun the post, and reaches `onError` without an `onResult`.
const extraSubmit = vi.hoisted(() => ({ throws: null as Error | null }));
vi.mock('sveltekit-superforms', async (original) => {
  const real = await original<typeof import('sveltekit-superforms')>();
  return {
    ...real,
    superForm: ((...args: Parameters<typeof real.superForm>) => {
      const form = real.superForm(...args);
      const enhance = ((el: HTMLFormElement, events?: Record<string, unknown>) => form.enhance(el, {
        ...events,
        onSubmit: (input: unknown) => {
          (events?.onSubmit as ((i: unknown) => void) | undefined)?.(input);
          if (extraSubmit.throws) throw extraSubmit.throws;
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
  extraSubmit.throws = null;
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

  it('ends when a later onSubmit hook throws, which reaches onError with no onResult (portal#3484)', async () => {
    const { form } = await open();
    extraSubmit.throws = new Error('a hook failed');
    // The panel's own onSubmit has begun the post by the time the hook throws.
    await submitEnhancedDeferred(form).catch(() => {});
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });

  it('a submit superforms would cancel for invalid data still posts, and the answer ends it: the form is novalidate', async () => {
    // No system memory id would fail the schema. The form is novalidate, so superforms skips client validation:
    // onSubmit and the post always go through together, and no cancelled submit can strand the post.
    const { form } = await open('');
    const { finish } = await submitEnhancedDeferred(form);
    expect(trackers.at(-1)!.pending).toBe(true);
    await finish(refusedResult('save'));
    await tick(5);
    expect(trackers.at(-1)!.pending).toBe(false);
  });

  it('ends on a success that carries no form, which gives onUpdated nothing to run on', async () => {
    const { form } = await open();
    await submitEnhancedWithRawResult(form, { type: 'success', status: 200, data: {} }).catch(() => {});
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
