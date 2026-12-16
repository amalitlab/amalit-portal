/**
 * portal#3372 — the retry and the scan run without reloading the page, so the index counts are read again on their own
 * afterwards. A retried node moves from failed to waiting, never to indexed; a read that fails says "could not be loaded"
 * and shows no numbers; the memory that asked owns its read; and an unsaved settings draft survives.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { OWNER, OWNER_ID, settingsForms, settingsGraph } from './settings-page.fixture';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
const fetchMock = vi.fn();
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock); });
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });
const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };

const counts = (indexed: number, waiting: number, failed: number) =>
  ({ status: 'ok', value: { indexed, waiting, failed, lastError: failed ? 'dimension-mismatch' : null, lastErrorAt: failed ? '2026-12-16T12:00:00.000Z' : null } });
const answer = (body: unknown, ok = true) => ({ ok, json: async () => body });

async function dataFor(id: string, vectorIndex: unknown) {
  const graph = settingsGraph({ id, vectorIndexEnabled: true });
  const f = await settingsForms(graph, true);
  return { graph, user: OWNER, ownerUserId: OWNER_ID, owner: { id: OWNER_ID, handle: 'holger', name: 'Holger' }, org: null, allOrgs: [], transferCanDelete: false, vectorIndex, ...f } as never;
}
async function mountOn(id: string, vectorIndex: unknown = counts(41, 0, 3)) {
  const data = await dataFor(id, vectorIndex);
  const props = reactiveProps<Record<string, unknown>>({ data, form: null as never });
  setStubPage(`http://localhost/app/memories/${id}/settings`, { id });
  page.update((p) => ({ ...p, data: data as Record<string, unknown> }));
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return { ...m, props };
}
const text = (t: HTMLElement, id: string) => t.querySelector(`[data-testid="${id}"]`)?.textContent?.trim() ?? null;
const retryForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/retryFailedEmbeddings"]')!;
const scanForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/checkVectorIndexHealth"]')!;
/** What the retry action answers: its validated form (superforms needs it) and the count queued. */
async function retried(n = 3) {
  const f = await settingsForms(settingsGraph({ id: 'mem-1', vectorIndexEnabled: true }), true);
  return { type: 'success' as const, status: 200, data: { form: f.retryEmbedsForm, retriedCount: n } };
}
const SCANNED = { type: 'success' as const, status: 200, data: {} };

describe('the counts are read again after a retry or a scan (#3372)', () => {
  it('after a retry: failed moves to waiting, and the page does not say the retry worked', async () => {
    const { target } = await mountOn('mem-1');
    expect(text(target, 'vector-index-failed')).toBe('3');
    fetchMock.mockResolvedValue(answer(counts(41, 3, 0)));
    await submitEnhancedWithResult(retryForm(target), await retried());
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toBe('/app/memories/mem-1/settings/vector-index');
    expect(text(target, 'vector-index-failed')).toBe('0');
    expect(text(target, 'vector-index-waiting')).toBe('3');
    expect(text(target, 'vector-index-indexed')).toBe('41');
    expect(target.textContent).not.toMatch(/now (work|index)/i);
  });

  it('after a scan', async () => {
    const { target } = await mountOn('mem-1');
    fetchMock.mockResolvedValue(answer(counts(44, 0, 0)));
    await submitEnhancedWithResult(scanForm(target), SCANNED);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(text(target, 'vector-index-indexed')).toBe('44');
  });

  it('a read that fails says so and shows no numbers, old or zero', async () => {
    const { target } = await mountOn('mem-1');
    fetchMock.mockRejectedValue(new Error('network'));
    await submitEnhancedWithResult(retryForm(target), await retried());
    await settle();
    expect(target.querySelector('[data-testid="vector-index-unavailable"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="vector-index-counts"]')).toBeNull();
  });

  it.each([
    ['a refused read', answer({ status: 'unavailable' }, false)],
    ['an answer that is not a read', answer({ rows: [] })],
    ['the server saying unavailable', answer({ status: 'unavailable' })],
  ])('%s is "could not be loaded", never counts', async (_n, res) => {
    const { target } = await mountOn('mem-1');
    fetchMock.mockResolvedValue(res);
    await submitEnhancedWithResult(retryForm(target), await retried());
    await settle();
    expect(target.querySelector('[data-testid="vector-index-unavailable"]')).not.toBeNull();
    expect(target.querySelector('[data-testid="vector-index-counts"]')).toBeNull();
  });

  it('a refused retry does not read the counts', async () => {
    const { target } = await mountOn('mem-1');
    const refused = await retried();
    await submitEnhancedWithResult(retryForm(target), { type: 'failure', status: 403, data: refused.data });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(text(target, 'vector-index-failed')).toBe('3');
  });

  it("a read made for memory A is dropped when the reader has moved to B", async () => {
    const { target, props } = await mountOn('mem-A', counts(10, 0, 1));
    let release!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => { release = r; }));
    await submitEnhancedWithResult(retryForm(target), await retried());
    props.data = await dataFor('mem-B', counts(99, 0, 0));
    await settle();
    release(answer(counts(1, 1, 1)));
    await settle();
    expect(text(target, 'vector-index-indexed')).toBe('99');
  });

  it('a read made before a reload does not replace the newer counts the reload brought', async () => {
    const { target, props } = await mountOn('mem-1', counts(41, 0, 3));
    let release!: (v: unknown) => void;
    fetchMock.mockReturnValue(new Promise((r) => { release = r; }));
    await submitEnhancedWithResult(retryForm(target), await retried());
    props.data = await dataFor('mem-1', counts(50, 0, 0));
    await settle();
    release(answer(counts(41, 3, 0)));
    await settle();
    expect(text(target, 'vector-index-indexed')).toBe('50');
  });

  it('keeps an unsaved settings draft, and reloads nothing else', async () => {
    const { target } = await mountOn('mem-1');
    const box = target.querySelector<HTMLInputElement>('form[action="?/updateVectorIndex"] input[type="checkbox"]')!;
    const saved = box.checked;
    box.checked = !saved;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(box.checked).toBe(!saved);
    fetchMock.mockResolvedValue(answer(counts(41, 3, 0)));
    await submitEnhancedWithResult(retryForm(target), await retried());
    await settle();
    expect(box.checked).toBe(!saved);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
