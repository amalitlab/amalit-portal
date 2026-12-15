/**
 * portal#2751 slice 17: the five superForms on the memory settings page name the shared `onError`. A POST that gets
 * no answer shows that form's own unknown-outcome copy (never the transport text), keeps the typed values, and leaves
 * the form able to submit again. A late no-answer from memory A never speaks on memory B. This was the last file on
 * the guard's NOT_YET_CONVERTED ratchet.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { beginEnhanced, submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));

import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  resetKitAppliedResults();
  vi.restoreAllMocks();
});

const networkFailure = () => ({ type: 'error', status: 500, error: new TypeError('Failed to fetch') }) as never;

async function mountSettings(ref = 'mem-1') {
  const graph = settingsGraph({ id: ref, visibility: 'PUBLIC', vectorIndexEnabled: true });
  const forms = await settingsForms(graph, true, ref);
  const dataFor = (g: typeof graph, f: typeof forms) => ({
    graph: g, user: OWNER, ownerUserId: OWNER_ID,
    owner: { id: OWNER_ID, handle: 'holger', name: 'Holger' },
    org: { id: 'org-1', members: [{ user: { id: OWNER_ID }, role: 'ADMIN' }] },
    allOrgs: [], transferCanDelete: true, canWriteMemory: true, canManageMemory: true,
    ...f,
  });
  const props = reactiveProps<Record<string, unknown>>({ data: dataFor(graph, forms) as never, form: null as never });
  setStubPage(`http://localhost/app/memories/${ref}/settings`, { id: ref });
  page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  const navigateTo = async (next: string) => {
    const g2 = settingsGraph({ id: next, visibility: 'PUBLIC', vectorIndexEnabled: true });
    const f2 = await settingsForms(g2, true, next);
    setStubPage(`http://localhost/app/memories/${next}/settings`, { id: next });
    props.data = dataFor(g2, f2) as never;
    page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
    flushSync();
    await tick(3);
  };
  return { navigateTo };
}

function click(label: RegExp) {
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => label.test(b.textContent ?? ''))!.click();
  flushSync();
}

// [name, form selector, the copy that names THIS action, how to reach the form]
const FORMS: ReadonlyArray<readonly [string, string, RegExp, () => void]> = [
  ['settings', 'form[action="?/update"]', /couldn.t confirm that the memory settings were saved\. You can try again\./i, () => click(/^Edit$/)],
  ['vector index', 'form[action="?/updateVectorIndex"]', /couldn.t confirm that the vector index settings were saved\. You can try again\./i, () => {}],
  ['retry embeds', 'form[action="?/retryFailedEmbeddings"]', /couldn.t confirm that the retry was started\. You can try again\./i, () => {}],
  ['schema', 'form[action="?/updateSchema"]', /couldn.t confirm that the schema was saved\. You can try again\./i, () => {}],
  ['delete', 'form[action="?/delete"]', /couldn.t confirm that the memory was deleted\. You can try again\./i, () => click(/^Delete/)],
];

describe('a settings-page POST that fails at the network layer', () => {
  it.each(FORMS)('%s: shows its own unknown-outcome copy, not the transport text, and can submit again', async (_n, selector, copy, open) => {
    await mountSettings();
    open();
    const form = document.querySelector<HTMLFormElement>(selector);
    expect(form, `${selector} is in the page`).not.toBeNull();
    const thrown: unknown[] = [];
    await submitEnhancedWithResult(form!, networkFailure()).catch((e) => thrown.push(e));
    await tick(3);
    expect(thrown).toEqual([]);
    expect(document.body.textContent).toMatch(copy);
    expect(document.body.textContent).not.toContain('Failed to fetch');
    expect((await submitEnhanced(form!)).cancelled).toBe(false);
  });

  it('a no-answer sent from memory A does not speak on memory B', async () => {
    const { navigateTo } = await mountSettings('mem-1');
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    await submitEnhancedWithResult(form, networkFailure());
    await tick(3);
    expect(document.body.textContent).toMatch(/couldn.t confirm that the schema was saved/i);
    await navigateTo('mem-2');
    expect(document.body.textContent).not.toMatch(/couldn.t confirm/i);
  });

  it('a no-answer that arrives after the reader moved to memory B is not B\'s copy', async () => {
    const { navigateTo } = await mountSettings('mem-1');
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    const deliver = await beginEnhanced(form);
    await navigateTo('mem-2');
    await deliver(networkFailure());
    await tick(3);
    expect(document.body.textContent).not.toMatch(/couldn.t confirm/i);
  });

  it('a second submit of the form while one is still pending is dropped, so a late no-answer has one owner', async () => {
    const { navigateTo } = await mountSettings('mem-1');
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    await beginEnhanced(form);
    await navigateTo('mem-2');
    const second = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    expect((await submitEnhanced(second)).cancelled).toBe(true);
  });

  it('a refresh of the same memory keeps its unconfirmed warning', async () => {
    const { navigateTo } = await mountSettings('mem-1');
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    await submitEnhancedWithResult(form, networkFailure());
    await tick(3);
    await navigateTo('mem-1');
    expect(document.body.textContent).toMatch(/couldn.t confirm that the schema was saved/i);
  });

  it('keeps what was typed after a no-answer, and sends it again', async () => {
    await mountSettings();
    const area = document.querySelector<HTMLTextAreaElement>('#schemaJson')!;
    area.value = '{"typed":"draft-2751"}';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
    await submitEnhancedWithResult(form, networkFailure());
    await tick(3);
    expect(document.querySelector<HTMLTextAreaElement>('#schemaJson')!.value).toBe('{"typed":"draft-2751"}');
    const again = await submitEnhanced(form, true);
    expect(again.cancelled).toBe(false);
    expect(again.formData.get('schemaJson')).toBe('{"typed":"draft-2751"}');
  });

  it('after the submit timeout a second submit is accepted, and the first one\'s late no-answer is dropped, not shown on B', async () => {
    vi.useFakeTimers();
    try {
      const { navigateTo } = await mountSettings('mem-1');
      const form = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
      const deliverA = await beginEnhanced(form);
      await vi.advanceTimersByTimeAsync(9000);
      await navigateTo('mem-2');
      const second = document.querySelector<HTMLFormElement>('form[action="?/updateSchema"]')!;
      const deliverB = await beginEnhanced(second);
      await deliverA(networkFailure());
      await tick(3);
      expect(document.body.textContent).not.toMatch(/couldn.t confirm/i);
      await deliverB(networkFailure());
      await tick(3);
      expect(document.body.textContent).toMatch(/couldn.t confirm that the schema was saved/i);
    } finally {
      vi.useRealTimers();
    }
  });
});
