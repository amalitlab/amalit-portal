/**
 * portal#3727: a memory chat message is kept in a memory, so it reads THAT memory's switch for authored remote images. The component is
 * told the answer (`images`) by the page that read it; told nothing, or anything but exactly true, it shows the text written and makes
 * no request.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import { mountComponent, tick } from '$lib/test/mountComponent';

vi.mock('sveltekit-superforms', () => ({
  superForm: (initial: { data: unknown }) => ({
    form: writable(initial.data), errors: writable({}), message: writable(null), submitting: writable(false),
    enhance: () => ({ destroy() {} }),
  }),
}));
vi.mock('sveltekit-superforms/adapters', async (orig) => ({ ...(await orig<Record<string, unknown>>()), zod4Client: () => ({}) }));

import ChatThread from './ChatThread.svelte';

const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const base = { basePath: '/app/memories/m', memoryUrn: null, sendForm: { data: { _kind: 'sendChatMessage', content: '' } } as never };
const message = { id: 'a', author: 'ada', content: `look ![remote](${REMOTE}) and <img src="${RAW}" alt="raw"> and ![stored](/api/assets/abc/content) done`, createdAt: '2026-08-14T09:00:00Z', nodeData: { loc: 'c:messages:1' } };
const requests = (t: HTMLElement) => [...t.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML).filter((h) => h.includes('tracker.example') || h.includes('/api/assets/'));

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); document.body.innerHTML = ''; });
async function mountWith(extra: Record<string, unknown>) {
  const m = mountComponent(ChatThread, { ...base, messages: [message], ...extra } as never);
  mounted.push(m);
  await tick();
  return m.target;
}

describe('a memory chat message follows the memory switch (#3727)', () => {
  it.each([
    ['told nothing', {}],
    ['told off', { images: false }],
    ['told something that is not exactly true', { images: 'true' }],
    ['told a number', { images: 1 }],
  ])('%s: no request, every image is the text written', async (_n, extra) => {
    const target = await mountWith(extra);
    expect(requests(target)).toEqual([]);
    expect(target.textContent).toContain(`![remote](${REMOTE})`);
    expect(target.textContent).toContain(`<img src="${RAW}"`);
    expect(target.textContent).toContain('![stored](/api/assets/abc/content)');
    expect(target.textContent).toContain('look');
    expect(target.textContent).toContain('done');
  });

  it('told on: the images render', async () => {
    const target = await mountWith({ images: true });
    const srcs = [...target.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(expect.arrayContaining([REMOTE, RAW, '/api/assets/abc/content']));
  });
});
