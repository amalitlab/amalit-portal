// portal#3174: the App and worker cards say what would be served on load, in one always-mounted status line that
// uses servedNowText's own strings. A refusal is state (plain text), a failed read is a quiet line, pending is empty.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import BootInstallCompile from './BootInstallCompile.svelte';
const mounted: { unmount: () => void }[] = [];
afterEach(() => { mounted.splice(0).forEach(m => m.unmount()); vi.unstubAllGlobals(); resetNavigationCalls(); });
const worker = { level: 'worker' as const, worker: 'w', app: 'a', agent: 'g' };
const app = { level: 'app' as const, app: 'a', agent: 'g' };
const keyOf = (o: typeof worker | typeof app) => o.level === 'app' ? 'appCompile:a:g' : 'workerCompile:w:a:g';
const compiled = { id: 'c', urn: 'hrn:node:example.com:install:boot:compiled', revision: 3, content: 'Synthetic prompt', pending: false, lint: null };
const viewOf = (o: typeof worker | typeof app, serve: unknown, extra = {}) => ({ key: keyOf(o), serve, source: null, canStart: false, compiled, pointerMatches: null, ...extra });
const response = (value: unknown) => ({ ok: true, json: async () => value });
async function settle() { for (let i = 0; i < 8; i++) { await Promise.resolve(); flushSync(); } }
const mount = (owner: typeof worker | typeof app, canManage: boolean | null = true) => { const m = mountComponent(BootInstallCompile, { owner, canManage }); mounted.push(m); return m; };
const line = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-serve-line]')!;
const served = (pointerLevel: 'WORKER' | 'APP_AGENT', compiledNodeId = 'other') => ({ refusal: null, served: { compiledNodeId, servedRevSeq: 4, pointerLevel } });
const SERVED_APP = 'A worker without its own prompt, a chat or a run started now would get revision 4 of the App’s prompt.';
const SERVED_WORKER = 'This worker’s next bind would get revision 4 of the worker’s own prompt.';
const refused = (reason: string) => `Right now it would be refused: ${reason}.`;
const REFUSALS: [string, string][] = [
  ['BOOT_PROMPT_NOT_APPROVED', 'no approved revision is available'],
  ['BOOT_PROMPT_NOT_SET', 'no prompt is set'],
  ['BOOT_PROMPT_TARGET_DELETED', 'the prompt it points at was removed'],
  ['BOOT_PROMPT_NOT_SIGNED', 'no signed revision is available'],
  ['BOOT_PROMPT_INSTALL_LICENSE_INACTIVE', 'the licence for this installation is not active'],
];
const UNKNOWN = 'Couldn’t read what would be served now.';
describe('portal#3174 load-time serve line', () => {
  it.each([[app, SERVED_APP, 'APP_AGENT'], [worker, SERVED_WORKER, 'WORKER']] as const)('%# states what would be served on load', async (owner, text, pointerLevel) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(owner, { refusal: null, served: { compiledNodeId: 'other', servedRevSeq: 4, pointerLevel } }))));
    const m = mount(owner); await settle();
    expect(line(m.target).textContent).toBe(text);
  });
  it('says "this prompt" when the served revision is the compiled node shown on the card', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(app, { refusal: null, served: { compiledNodeId: 'c', servedRevSeq: 3, pointerLevel: 'APP_AGENT' } }))));
    const m = mount(app); await settle();
    expect(line(m.target).textContent).toContain('revision 3 of this prompt');
  });
  for (const owner of [app, worker]) {
    it.each(REFUSALS)(`${owner.level} card: %s is stated with its own reason, as plain text`, async (code, reason) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(owner, { refusal: code, served: null }))));
      const m = mount(owner); await settle();
      expect(line(m.target).textContent).toBe(refused(reason));
      expect(line(m.target).textContent).not.toBe(UNKNOWN);
    });
  }
  it.each([
    ['a code a newer server adds', { refusal: 'BOOT_PROMPT_SOMETHING_NEW', served: null }],
    ['a null answer (failed or withheld)', null],
    ['neither served nor refused', { refusal: null, served: null }],
  ])('%s is the quiet could-not-read line, with the card still rendered', async (_n, serve) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(app, serve))));
    const m = mount(app); await settle();
    expect(line(m.target).textContent).toBe(UNKNOWN);
    expect(m.target.textContent).toContain('Compiled revision 3');
    expect([...m.target.querySelectorAll('button')].map(b => b.textContent)).toContain('Update the prompt');
  });
  it('is empty while the read is pending: the unknown text never flashes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(new Promise(() => {})));
    const m = mount(app); await settle();
    expect(line(m.target)).not.toBeNull();
    expect(line(m.target).textContent).toBe('');
  });
  it('is empty when the card itself could not load, never the unknown text', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({ failed: true }) }));
    const m = mount(app); await settle();
    expect(line(m.target).textContent).toBe('');
  });
  it.each([false, null])('a viewer without controls (%s) sees the same line', async canManage => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(worker, { refusal: 'BOOT_PROMPT_NOT_SIGNED', served: null }))));
    const m = mount(worker, canManage); await settle();
    expect(line(m.target).textContent).toBe(refused('no signed revision is available'));
    expect([...m.target.querySelectorAll('button')].map(b => b.textContent)).not.toContain('Update the prompt');
  });
  it('is a status region, not an alert, with no error colour on a refusal', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(app, { refusal: 'BOOT_PROMPT_NOT_APPROVED', served: null }))));
    const m = mount(app); await settle();
    const el = line(m.target);
    expect(el.getAttribute('role')).toBe('status');
    expect(el.closest('[role=alert]')).toBeNull();
    expect(el.className).not.toMatch(/red|amber|text-.*-(600|700)/);
    expect(el.querySelector('svg, img')).toBeNull();
  });
  it('sits above the write controls and before the provenance table', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(viewOf(app, served('WORKER')))));
    const m = mount(app); await settle();
    const el = line(m.target);
    const update = [...m.target.querySelectorAll('button')].find(b => b.textContent === 'Update the prompt')!;
    expect(el.compareDocumentPosition(update) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const provenance = await vi.waitFor(() => { const p = m.target.querySelector('[aria-label="Compiled prompt provenance"]'); expect(p).not.toBeNull(); return p!; });
    expect(el.compareDocumentPosition(provenance) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('updates in place after a write and the served sentence appears once on screen', async () => {
    let n = 0;
    const fetcher = vi.fn().mockImplementation(async (_i: unknown, init?: { method?: string }) => {
      if (init?.method === 'POST') return response({ ok: true, key: keyOf(worker), text: 'Built revision 4. It isn’t approved yet. The worker’s pointer wasn’t changed.' });
      n++;
      return response(viewOf(worker, n === 1 ? { refusal: 'BOOT_PROMPT_NOT_APPROVED', served: null } : served('WORKER')));
    });
    vi.stubGlobal('fetch', fetcher);
    const m = mount(worker); await settle();
    const before = line(m.target);
    expect(before.textContent).toBe(refused('no approved revision is available'));
    [...m.target.querySelectorAll('button')].find(b => b.textContent === 'Update the prompt')!.click(); await settle();
    expect(line(m.target)).toBe(before);
    expect(before.textContent).toBe(SERVED_WORKER);
    expect(m.target.textContent!.split('next bind would get').length - 1).toBe(1);
    expect(m.target.textContent).toContain('Built revision 4.');
    expect(m.target.textContent).not.toContain('Right now it would be refused');
  });
  it('a refused write reloads the card, so the line follows the changed serve answer and the refusal stays in the notice', async () => {
    let n = 0;
    const fetcher = vi.fn().mockImplementation(async (_i: unknown, init?: { method?: string }) => {
      if (init?.method === 'POST') return response({ ok: false, key: keyOf(app), text: 'The prompt couldn’t be built right now. Try again.' });
      n++;
      return response(viewOf(app, n === 1 ? served('APP_AGENT') : { refusal: 'BOOT_PROMPT_INSTALL_LICENSE_INACTIVE', served: null }));
    });
    vi.stubGlobal('fetch', fetcher);
    const m = mount(app); await settle();
    expect(line(m.target).textContent).toBe(SERVED_APP);
    [...m.target.querySelectorAll('button')].find(b => b.textContent === 'Update the prompt')!.click(); flushSync();
    [...m.target.querySelectorAll('button')].find(b => b.textContent === 'Build and point App')!.click(); await settle();
    expect(line(m.target).textContent).toBe(refused('the licence for this installation is not active'));
    expect([...m.target.querySelectorAll('[role=alert]')].map(el => el.textContent)).toContain('The prompt couldn’t be built right now. Try again.');
  });
});
