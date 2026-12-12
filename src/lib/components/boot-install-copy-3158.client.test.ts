/**
 * portal#3158 pins 11-13: the App's compile copy says serving needs a revision that is approved and,
 * where the organisation requires signing, also signed. Copy only: the card makes no new read.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import { compileOwnerKey } from '$lib/boot-install';
import BootInstallCompile from './BootInstallCompile.svelte';

const mounted: { unmount: () => void }[] = [];
afterEach(() => { mounted.splice(0).forEach((m) => m.unmount()); vi.unstubAllGlobals(); });
const app = { level: 'app' as const, app: 'a', agent: 'g' };
const worker = { level: 'worker' as const, worker: 'w', app: 'a', agent: 'g' };
const view = { source: null, canStart: false, compiled: null, pointerMatches: null };
async function settle() { for (let i = 0; i < 8; i++) { await Promise.resolve(); flushSync(); } }
async function mount(props: { owner: typeof app | typeof worker; canManage: boolean | null; impersonating?: boolean }) {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ...view, key: compileOwnerKey(props.owner) }) });
  vi.stubGlobal('fetch', fetcher);
  const m = mountComponent(BootInstallCompile, props); mounted.push(m); await settle();
  // A card that failed to load shows no copy at all, which would pass every absence assertion.
  expect(m.target.querySelector('[role=alert]')!.textContent).toBe('');
  return { root: m.target, fetcher };
}
const PARAGRAPH = 'This also points the App at the built prompt. Workers without their own prompt, chats and runs then get it once it can be served, and are refused until then. Serving needs a revision that is approved and, where the organisation requires signing, also signed. Workers with their own prompt keep it.';
const CONFIRM = 'Build this prompt and point the App at it? Workers without their own prompt, chats and runs can be refused until a revision of this prompt can be served.';
const texts = (root: HTMLElement) => [...root.querySelectorAll('p')].map((p) => p.textContent!.trim());

describe('portal#3158 the App compile copy', () => {
  it('pin 11: the pointing paragraph names signing, not approval alone', async () => {
    const { root } = await mount({ owner: app, canManage: true });
    expect(texts(root)).toContain(PARAGRAPH);
  });
  it('pin 12: the confirm does not say approval ends the refusal', async () => {
    const { root } = await mount({ owner: app, canManage: true });
    [...root.querySelectorAll('button')].find((b) => b.textContent === 'Update the prompt')!.click();
    flushSync();
    expect(texts(root)).toContain(CONFIRM);
    expect(root.textContent).not.toContain('until an approved revision is available');
  });
  it.each([
    ['not a manager', { canManage: false }],
    ['management unknown', { canManage: null }],
    ['impersonating', { canManage: true, impersonating: true }],
  ])('pin 13: neither line shows when %s', async (_name, props) => {
    const { root } = await mount({ owner: app, ...props });
    // The confirm only exists after a click, so the control that opens it must be absent too.
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Update the prompt');
    expect(texts(root)).not.toContain(PARAGRAPH);
    expect(texts(root)).not.toContain(CONFIRM);
  });
  it('pin 13: the App card asks for nothing beyond its own state', async () => {
    const { fetcher } = await mount({ owner: app, canManage: true });
    expect(fetcher.mock.calls.map(([url]) => String(url).split('?')[0])).toEqual(['/app/boot-prompt']);
  });
  it('pin 13: the paragraph is App-only, and the worker card asks for nothing beyond its own state', async () => {
    const { root, fetcher } = await mount({ owner: worker, canManage: true });
    expect(texts(root)).not.toContain(PARAGRAPH);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
