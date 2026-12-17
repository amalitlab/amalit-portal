/**
 * portal#3335 — the personal-data access record page, mounted: what it says before it shows a row, the four row
 * kinds, and that paging by cursor never claims to be a complete audit.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });

const actor = { id: 'u1', kind: 'PERSON', name: 'Ada', erased: false };
const row = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: 'LIST_CHANGE', recordedAt: '2026-12-01T10:00:00Z', actor, harness: null, toolName: null, path: null, listRevision: null,
  missedCount: null, gapFirstAt: null, gapLastAt: null, entries: [{ kind: 'PATH', pattern: 'a/**' }], reviewerUserIds: null, sessionId: null, ...over,
});
const data = (over: Record<string, unknown> = {}) => ({
  appId: 'app-1', appName: 'Team', reviewerNames: { u1: 'Ada' },
  first: { items: [row('r1')], hasMore: false, endCursor: null }, ...over,
});
function mountIt(d: unknown) {
  const m = mountComponent(Page as never, { data: d });
  mounted.push(m as never);
  flushSync();
  return m.target;
}
const byText = (t: HTMLElement, text: string) => [...t.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);

describe('the record page, for an App that is gone', () => {
  it('renders with no name and no reviewers, and links to no App page that is not there', () => {
    const t = mountIt(data({ appName: null, reviewerNames: {} }));
    expect(t.querySelector('h1')!.textContent).toBe('Personal data access record');
    const crumbs = [...t.querySelectorAll('nav a')].map((a) => a.getAttribute('href'));
    expect(crumbs).toEqual(['/app/apps']);
    expect(t.querySelector('nav')!.textContent).toContain('app-1');
  });
  it('a readable App still links back to its settings', () => {
    const t = mountIt(data());
    expect([...t.querySelectorAll('nav a')].map((a) => a.getAttribute('href'))).toContain('/app/apps/app-1?tab=settings&section=pii-access');
  });
});

describe('the record page', () => {
  it('says what the record is before any row, with one title', () => {
    const t = mountIt(data());
    expect(t.querySelectorAll('h1')).toHaveLength(1);
    expect(t.querySelector('h1')!.textContent).toBe('Personal data access record');
    expect(t.textContent).toContain('This record logs access attempts. It shows neither the outcome nor what was read.');
  });
  it('says no agent has recorded access while no ACCESS row exists, and stops saying it once one does', () => {
    expect(mountIt(data()).querySelector('[data-testid="pii-no-harness"]')).not.toBeNull();
    const access = row('r2', { kind: 'ACCESS', toolName: 'Read', path: 'a.csv', entries: null });
    expect(mountIt(data({ first: { items: [access], hasMore: false, endCursor: null } })).querySelector('[data-testid="pii-no-harness"]')).toBeNull();
  });
  it('an empty record says only that nothing has been recorded', () => {
    const t = mountIt(data({ first: { items: [], hasMore: false, endCursor: null } }));
    expect(t.textContent).toContain('Nothing has been recorded yet.');
    expect(t.querySelector('[data-testid="pii-no-harness"]')).toBeNull();
  });
  it('does not claim no agent has recorded access while older pages remain', () => {
    expect(mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } })).querySelector('[data-testid="pii-no-harness"]')).toBeNull();
  });
  it('shows all four row kinds, and a change row expands to the whole new list or the people named', () => {
    const items = [
      row('a', { kind: 'ACCESS', toolName: 'Read', path: 'x.csv', entries: null }),
      row('g', { kind: 'GAP', missedCount: 3, gapFirstAt: '2026-12-01T09:00:00Z', gapLastAt: '2026-12-01T09:30:00Z', entries: null }),
      row('l'),
      row('v', { kind: 'REVIEWERS_CHANGE', reviewerUserIds: ['u1'], entries: null }),
    ];
    const t = mountIt(data({ first: { items, hasMore: false, endCursor: null } }));
    const text = t.textContent!;
    expect(text).toContain('Read on x.csv');
    expect(text).toMatch(/3 accesses were missed between/);
    expect(text).toContain('List replaced, 1 entry');
    expect(text).toContain('Reviewers replaced: Ada');
    expect(text).not.toContain('a/**');
    const toggles = [...t.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].filter((b) => /^Show the (list|people)$/.test(b.textContent!.trim()));
    // Each says what it opens, and its accessible name starts with the visible words and carries the row's time.
    expect(toggles.map((b) => b.textContent!.trim())).toEqual(['Show the list', 'Show the people']);
    for (const b of toggles) expect(b.getAttribute('aria-label')!.startsWith(b.textContent!.trim())).toBe(true);
    for (const b of toggles) b.click();
    flushSync();
    expect(t.textContent).toContain('a/**');
  });
});

describe('paging', () => {
  const older = { items: [row('r9')], hasMore: false, endCursor: 'c2' };
  it('offers "Show older" only while older rows remain, and no page-number footer', () => {
    expect(byText(mountIt(data()), 'Show older')).toBeUndefined();
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    expect(byText(t, 'Show older')).toBeDefined();
    expect(t.textContent).not.toMatch(/Page \d/);
  });
  it('the first page carries no audit note; reading further adds it, and "Start again" goes back to the top', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => older }));
    vi.stubGlobal('fetch', fetchMock);
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    expect(t.querySelector('[data-testid="pii-not-an-audit"]')).toBeNull();
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(t.querySelector('[data-testid="pii-not-an-audit"]')).not.toBeNull());
    expect(fetchMock).toHaveBeenCalledWith('/app/apps/app-1/personal-data-record/page?after=c1', expect.anything());
    expect(t.querySelector('[data-testid="pii-not-an-audit"]')!.textContent).toContain('Entries written while you read may be missing. For a full audit, start again from the top.');
    expect(byText(t, 'Show older')).toBeUndefined();
    // Loading is announced, and focus moves to the list because the button that held it is gone.
    expect(t.querySelector('[data-testid="pii-record-say"]')!.textContent).toContain('1 older entry added');
    expect(document.activeElement).toBe(t.querySelector('[data-testid="pii-record-list"]'));
    // "Start again" reads the newest page anew: a row written meanwhile appears.
    const fresh = { items: [row('r0-new'), row('r1')], hasMore: true, endCursor: 'c1' };
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => fresh }));
    byText(t, 'Start again')!.click();
    await vi.waitFor(() => expect(t.querySelector('[data-testid="pii-not-an-audit"]')).toBeNull());
    expect(fetchMock).toHaveBeenLastCalledWith('/app/apps/app-1/personal-data-record/page', expect.anything());
    expect(byText(t, 'Show older')).toBeDefined();
    expect(t.textContent!.match(/List replaced/g)).toHaveLength(2);
  });
  it('one older entry is said in the singular', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => older })));
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(t.querySelector('[data-testid="pii-record-say"]')!.textContent!.trim()).toBe('1 older entry added'));
  });
  it('a failed "Start again" says the restart failed, not that older entries could not be read', async () => {
    const fetchMock = vi.fn(async (): Promise<unknown> => ({ ok: true, json: async () => older }));
    vi.stubGlobal('fetch', fetchMock);
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(byText(t, 'Start again')).toBeDefined());
    fetchMock.mockImplementation(async () => ({ ok: false }));
    byText(t, 'Start again')!.click();
    const say = () => t.querySelector('[data-testid="pii-record-say"]')!.textContent!.trim();
    await vi.waitFor(() => expect(say()).toBe('Could not start again from the newest entries. Try again.'));
    expect(t.textContent!.match(/List replaced/g)).toHaveLength(2);
  });
  it('a read started for the new App before the page has caught up with the change is kept', async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ items: [row('b2'), row('b3')], hasMore: false, endCursor: 'd2' }) }));
    vi.stubGlobal('fetch', fetchMock);
    const reactive = reactiveProps({ data: data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }) });
    const m = mountComponent(Page as never, reactive as never);
    mounted.push(m as never);
    flushSync();
    const button = byText(m.target, 'Show older')!;
    reactive.data = data({ appId: 'app-2', first: { items: [row('x1')], hasMore: true, endCursor: 'd1' } });
    button.click(); // no flush: the data has changed, effects have not run
    await vi.waitFor(() => expect(m.target.textContent!.match(/List replaced/g)).toHaveLength(3));
    expect(fetchMock).toHaveBeenCalledWith('/app/apps/app-2/personal-data-record/page?after=d1', expect.anything());
  });
  it('a failed older read says so and keeps what is shown', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(t.querySelector('[data-testid="pii-record-say"]')!.textContent).toContain('Older entries'));
    expect(t.querySelector('[data-testid="pii-record-say"]')!.textContent).toContain('Older entries could not be read');
    expect(byText(t, 'Show older')).toBeDefined();
  });
  it('an equal-size second page is announced again: the message is emptied first, so it is inserted anew', async () => {
    const mk = (n: number, hasMore: boolean, cursor: string) => ({ items: Array.from({ length: n }, (_, i) => row(`${cursor}-${i}`)), hasMore, endCursor: cursor });
    const pages = [mk(2, true, 'c2'), mk(2, false, 'c3')];
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => pages.shift() })));
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    const say = () => t.querySelector('[data-testid="pii-record-say"]')!;
    const texts: string[] = [];
    new MutationObserver(() => texts.push(say().textContent!.trim())).observe(say(), { childList: true, subtree: true, characterData: true });
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(say().textContent).toContain('2 older entries added'));
    byText(t, 'Show older')!.click();
    await vi.waitFor(() => expect(pages).toHaveLength(0));
    await vi.waitFor(() => expect(texts.filter((x) => x === '2 older entries added').length).toBeGreaterThanOrEqual(2));
    expect(texts).toContain('');
  });
  it('Show older stays focusable while it loads, so a keyboard user keeps their place', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    vi.stubGlobal('fetch', vi.fn(async () => { await gate; return { ok: true, json: async () => ({ items: [row('r9')], hasMore: true, endCursor: 'c2' }) }; }));
    const t = mountIt(data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }));
    const btn = byText(t, 'Show older')!;
    btn.focus();
    btn.click();
    flushSync();
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(btn);
    btn.click(); // a second press while loading does nothing
    release();
    await vi.waitFor(() => expect(btn.getAttribute('aria-disabled')).toBe('false'));
    expect(document.activeElement).toBe(btn);
    expect((fetch as unknown as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });
  it('shows no page-number footer however many rows are loaded, and every row stays', () => {
    const items = Array.from({ length: 1200 }, (_, i) => row(`b${i}`));
    const t = mountIt(data({ first: { items, hasMore: false, endCursor: null } }));
    expect(t.textContent).not.toMatch(/Page \d|Rows per page/i);
    expect(t.textContent!.match(/List replaced/g)).toHaveLength(1200);
  });
  it('another App\'s record starts from its own first page, not the last App\'s older pages', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items: [row('old')], hasMore: false, endCursor: 'c2' }) })));
    const reactive = reactiveProps({ data: data({ first: { items: [row('r1')], hasMore: true, endCursor: 'c1' } }) });
    const m = mountComponent(Page as never, reactive as never);
    mounted.push(m as never);
    flushSync();
    byText(m.target, 'Show older')!.click();
    await vi.waitFor(() => expect(m.target.querySelector('[data-testid="pii-not-an-audit"]')).not.toBeNull());
    reactive.data = data({ appId: 'app-2', first: { items: [row('x1')], hasMore: true, endCursor: 'd1' } });
    flushSync();
    await tick();
    expect(m.target.querySelector('[data-testid="pii-not-an-audit"]')).toBeNull();
    expect(m.target.textContent!.match(/List replaced/g)).toHaveLength(1);
  });

  describe('an answer that lands after the reader moved to another App\'s record', () => {
    const fromA = (id: string) => row(id, { kind: 'REVIEWERS_CHANGE', entries: null, reviewerUserIds: ['from-A'] });
    const fromB = (id: string) => row(id, { kind: 'REVIEWERS_CHANGE', entries: null, reviewerUserIds: ['from-B'] });
    const gate = () => { let release!: () => void; const p = new Promise<void>((r) => { release = r; }); return { p, release }; };
    const page = (items: unknown[], hasMore: boolean, endCursor: string | null) => ({ ok: true, json: async () => ({ items, hasMore, endCursor }) });
    const settle = () => new Promise((r) => setTimeout(r, 20));
    function open(first: unknown) {
      const reactive = reactiveProps({ data: data({ first }) });
      const m = mountComponent(Page as never, reactive as never);
      mounted.push(m as never);
      flushSync();
      return { m, reactive };
    }
    async function toApp2(reactive: { data: unknown }, first: unknown) {
      reactive.data = data({ appId: 'app-2', first });
      flushSync();
      await tick();
    }
    it('Show older: A\'s rows and cursor never reach B, and a dropped read does not release B\'s own', async () => {
      const a = gate();
      const calls: string[] = [];
      vi.stubGlobal('fetch', vi.fn(async (u: string) => { calls.push(u); if (calls.length === 1) { await a.p; return page([fromA('A-late')], true, 'A-cursor'); } return b.p.then(() => page([fromB('B2')], false, 'b2')); }));
      const b = gate();
      const { m, reactive } = open({ items: [fromA('A1')], hasMore: true, endCursor: 'a1' });
      byText(m.target, 'Show older')!.click();
      flushSync();
      await toApp2(reactive, { items: [fromB('B1')], hasMore: true, endCursor: 'b1' });
      byText(m.target, 'Show older')!.click(); // B's own read, still loading
      flushSync();
      a.release(); // A's answer lands while B's read is in flight
      await settle();
      expect(m.target.textContent).not.toContain('from-A');
      expect(m.target.querySelector('[data-testid="pii-not-an-audit"]')).toBeNull();
      byText(m.target, 'Show older')!.click(); // must still be dropped: B is loading
      flushSync();
      expect(calls).toEqual(['/app/apps/app-1/personal-data-record/page?after=a1', '/app/apps/app-2/personal-data-record/page?after=b1']);
      b.release();
      await vi.waitFor(() => expect(m.target.textContent).toContain('from-B'));
      expect(m.target.textContent).not.toContain('from-A');
    });
    it('Show older: A\'s last page, answering late, does not move focus on B\'s record', async () => {
      const a = gate();
      vi.stubGlobal('fetch', vi.fn(async () => { await a.p; return page([fromA('A-last')], false, null); }));
      const { m, reactive } = open({ items: [fromA('A1')], hasMore: true, endCursor: 'a1' });
      byText(m.target, 'Show older')!.click();
      flushSync();
      await toApp2(reactive, { items: [fromB('B1')], hasMore: true, endCursor: 'b1' });
      const here = byText(m.target, 'Show older')!;
      here.focus();
      a.release();
      await settle();
      expect(document.activeElement).toBe(here);
    });
    it('Start again: A\'s fresh page does not replace B\'s first page', async () => {
      const g1 = gate();
      const g2 = gate();
      let n = 0;
      vi.stubGlobal('fetch', vi.fn(async () => { n += 1; if (n === 1) { await g1.p; return page([fromA('A2')], true, 'a2'); } await g2.p; return page([fromA('A-fresh')], false, null); }));
      const { m, reactive } = open({ items: [fromA('A1')], hasMore: true, endCursor: 'a1' });
      byText(m.target, 'Show older')!.click();
      g1.release();
      await vi.waitFor(() => expect(byText(m.target, 'Start again')).toBeDefined());
      byText(m.target, 'Start again')!.click();
      flushSync();
      await toApp2(reactive, { items: [fromB('B1')], hasMore: false, endCursor: null });
      g2.release();
      await settle();
      expect(m.target.textContent).not.toContain('from-A');
      expect(m.target.textContent).toContain('from-B');
      expect(m.target.querySelector('[data-testid="pii-not-an-audit"]')).toBeNull();
    });
  });
});
