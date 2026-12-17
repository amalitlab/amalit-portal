/** portal#3415 — the deleted-Apps list, mounted: what a row says and links to, and the three empty states. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

const item = (id: string, over: Record<string, unknown> = {}) => ({ appId: id, name: `App ${id}`, deletedAt: '2026-12-01T10:00:00Z', ...over });
function mountIt(d: Record<string, unknown>) {
  const m = mountComponent(Page as never, { data: d });
  mounted.push(m as never);
  flushSync();
  return m.target;
}
const first = (items: unknown[], hasMore = false, endCursor: string | null = null) => ({ unavailable: false, first: { items, hasMore, endCursor } });

describe('the deleted Apps list', () => {
  it('shows each App by its name at deletion, its id and when it was deleted, linking to its record by id', () => {
    const t = mountIt(first([item('a1'), item('a2')]));
    expect(t.querySelectorAll('h2')).toHaveLength(1);
    const rows = [...t.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('App a1');
    expect(rows[0].textContent).toContain('a1');
    const links = [...t.querySelectorAll('tbody a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/app/apps/a1/personal-data-record', '/app/apps/a2/personal-data-record']);
  });
  it('says there are none, and says nothing of a record', () => {
    const t = mountIt(first([]));
    expect(t.querySelector('[data-testid="deleted-apps-empty"]')!.textContent).toBe('No deleted App has a personal data access record.');
    expect(t.querySelector('table')).toBeNull();
  });
  it('says it is unavailable while signed in as someone else, not that there are none', () => {
    const t = mountIt({ unavailable: true, first: null });
    expect(t.querySelector('[data-testid="deleted-apps-unavailable"]')).not.toBeNull();
    expect(t.querySelector('[data-testid="deleted-apps-empty"]')).toBeNull();
  });
  it('offers "Show more" only while earlier deletions remain, and adds the next page', async () => {
    const fetchMock = vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ items: [item('a3')], hasMore: false, endCursor: null }) }));
    vi.stubGlobal('fetch', fetchMock);
    const t = mountIt(first([item('a1')], true, 'c1'));
    const more = [...t.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Show more')!;
    more.click();
    await vi.waitFor(() => expect(t.querySelectorAll('tbody tr')).toHaveLength(2));
    expect(fetchMock.mock.calls[0][0]).toBe('/app/account/deleted-apps/page?after=c1');
    expect([...t.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Show more')).toBe(false);
  });
  it('shows the Apps "Show more" loaded, with no second pager, and keeps focus inside the page', async () => {
    const more = Array.from({ length: 8 }, (_, i) => item(`b${i}`));
    vi.stubGlobal('fetch', vi.fn(async (_url: string) => ({ ok: true, json: async () => ({ items: more, hasMore: false, endCursor: null }) })));
    const t = mountIt(first(Array.from({ length: 20 }, (_, i) => item(`a${i}`)), true, 'c1'));
    expect(t.querySelectorAll('tbody tr')).toHaveLength(20);
    const btn = [...t.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Show more')!;
    btn.focus();
    btn.click();
    await vi.waitFor(() => expect(t.querySelectorAll('tbody tr')).toHaveLength(28));
    // No table pager next to the cursor: one way to page.
    expect(t.textContent).not.toMatch(/Page \d+ of \d+/);
    expect(t.querySelector('[data-testid="deleted-apps-say"]')!.textContent).toContain('8 more Apps loaded');
    // The button went with the last page: focus is on the first new row's link, never the body.
    expect(document.activeElement).toBe(t.querySelector('[data-app-id="b0"] a'));
  });
  it('says the search covers the Apps loaded so far while more remain', () => {
    expect(mountIt(first([item('a1')], true, 'c1')).textContent).toContain('Search covers the Apps loaded so far.');
    expect(mountIt(first([item('a1')])).textContent).not.toContain('Search covers the Apps loaded so far.');
  });
  it('a failed next page says so and keeps what is shown', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })));
    const t = mountIt(first([item('a1')], true, 'c1'));
    [...t.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Show more')!.click();
    await vi.waitFor(() => expect(t.textContent).toContain('The next Apps could not be read.'));
    expect(t.querySelectorAll('tbody tr')).toHaveLength(1);
  });
});
