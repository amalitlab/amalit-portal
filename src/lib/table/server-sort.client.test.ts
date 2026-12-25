/**
 * portal#3340 — a header click on a column the server sorts asks the server (the grid navigates to the same list in
 * that order); a click on a column only the portal computes sorts the page in the browser and asks nothing.
 * Mounted, with real header clicks: a loader pin cannot see what a header does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import UsageEventsTable from '$lib/components/table/UsageEventsTable.svelte';
import SelectTask from '$lib/components/agent-tasks/SelectTask.svelte';
import Harness from '$lib/test/fixtures/TaskBoardHarness.svelte';
import { withServerSort } from '$lib/table/server-sort';

const mounted: Mounted<any>[] = [];
beforeEach(() => resetNavigationCalls());
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });
const header = (m: Mounted<any>, label: string) => [...m.target.querySelectorAll('th')].find((th) => th.textContent?.trim().startsWith(label)) as HTMLElement;
// The Usage grid keeps its own header markup (no aria-sort): its indicator glyph is the state on screen.
const arrow = (m: Mounted<any>, label: string) => header(m, label).textContent?.match(/[▲▼⇅]/)?.[0];
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => c.args[0]);

const events = Array.from({ length: 3 }, (_, i) => ({ id: `e${i}`, type: 'node.get', nodeLoc: `a:b:n${i}`, appId: null, sessionId: null, model: `m${i}`, tokensIn: 1, tokensOut: 2, createdAt: new Date(Date.UTC(2026, 9, 24, i)).toISOString() }));
function usage(sort: { id: string; desc: boolean } | null = null) {
  const sortHref = vi.fn((next) => withServerSort('/app/memories/m1/usage', next));
  const m = mountComponent(UsageEventsTable as never, { events, listKey: 'test:usage-sort', sort, sortHref } as never) as Mounted<any>;
  mounted.push(m);
  return { m, sortHref };
}

describe('a server-sorted grid (Usage)', () => {
  it('shows the sort the server served, and the default (Time, newest first) when it served none', async () => {
    await tick(3);
    expect(arrow(usage().m, 'Time')).toBe('▼');
    expect(arrow(usage({ id: 'model', desc: false }).m, 'Model')).toBe('▲');
  });

  it('a click on Model asks the server: it navigates to the list sorted by Model', async () => {
    const { m, sortHref } = usage();
    header(m, 'Model').click(); await tick(4);
    expect(sortHref).toHaveBeenCalledWith({ id: 'model', desc: false });
    expect(gotos()).toEqual(['/app/memories/m1/usage?sort=model&dir=asc']);
  });

  it('a second click on the served column reverses it, still on the server', async () => {
    const { m } = usage({ id: 'model', desc: false });
    header(m, 'Model').click(); await tick(4);
    expect(gotos()).toEqual(['/app/memories/m1/usage?sort=model&dir=desc']);
  });

  it('a click on a column only the portal computes (Tokens) asks the server nothing', async () => {
    const { m, sortHref } = usage();
    header(m, 'Tokens').click(); await tick(4);
    expect(sortHref).not.toHaveBeenCalled();
    expect(gotos()).toEqual([]);
    expect(arrow(m, 'Tokens')).toBe('▼'); // a number sorts largest first on the first click
  });

  it('a click back on a server column leaves the browser sort and asks the server again', async () => {
    const { m } = usage();
    header(m, 'Tokens').click(); await tick(4);
    header(m, 'Type').click(); await tick(4);
    expect(gotos()).toEqual(['/app/memories/m1/usage?sort=type&dir=asc']);
    expect(arrow(m, 'Tokens')).toBe('⇅');
  });

  it('a link that already carries a sort keeps it on screen after the reader clicks nothing', async () => {
    const { m } = usage({ id: 'type', desc: true });
    await tick(3);
    expect(arrow(m, 'Type')).toBe('▼');
    expect(gotos()).toEqual([]);
  });
});

describe('the task board header', () => {
  const row = (i: number) => ({ id: `t${i}`, handle: `AT0.${i}`, title: `Task ${i}`, parentTaskId: null, status: 'STARTED', queued: false, waitingOnChildren: false, blocked: false, source: null, owner: null, assignee: null, startBy: null, createdAt: '2026-10-29T00:00:00Z', updatedAt: null, tags: [] });
  const data = (over: Record<string, unknown> = {}) => ({
    app: { id: 'app-1', name: 'Team', urn: 'hrn:app:acme.com:team', organizationId: null }, view: 'board', filter: 'all', text: '', loadedAt: '2026-10-29T00:00:00Z', impersonating: null,
    candidates: { workers: [], people: [], peopleWithheld: false, peopleFailed: false },
    board: { kind: 'ok', value: { tasks: [row(1), row(2)], total: 120, hasMore: true, page: 2, pageSize: 50 } }, ...over,
  });
  async function board(over = {}) { const m = mountComponent(Harness as never, { initial: data(over) } as never) as Mounted<any>; mounted.push(m); await tick(4); return m; }

  it('shows Updated, newest first, by default: the order it asks the server for', async () => {
    expect(header(await board(), 'Updated').getAttribute('aria-sort')).toBe('descending');
  });

  it('a click on Task goes to the first page of the board sorted by Task, keeping the filter', async () => {
    const m = await board();
    header(m, 'Task').click(); await tick(4);
    expect(gotos()).toEqual(['/app/apps/app-1/tasks?status=all&sort=title&dir=asc']);
  });

  it('a click on the default column reverses it on the server', async () => {
    const m = await board();
    header(m, 'Updated').click(); await tick(4);
    expect(gotos()).toEqual(['/app/apps/app-1/tasks?status=all&sort=updated&dir=asc']);
  });

  it('a click on Priority (computed here) sorts the page and asks nothing', async () => {
    const m = await board();
    header(m, 'Priority').click(); await tick(4);
    expect(gotos()).toEqual([]);
  });

  it('the Next link keeps the sort', async () => {
    const m = await board({ sort: { id: 'title', desc: false }, sortAsked: true });
    const next = [...m.target.querySelectorAll('a')].find((a) => /^Next page/.test(a.textContent?.trim() ?? ''))!;
    expect(next.getAttribute('href')).toBe('/app/apps/app-1/tasks?status=all&sort=title&dir=asc&page=3');
  });
});

describe('the task picker header', () => {
  const choice = (id: string) => ({ id, appId: 'app', title: `Title ${id}`, handle: 'AT1.2', status: 'PENDING' });
  const answer = (items: unknown[], hasMore = false) => ({ ok: true, json: async () => ({ kind: 'ok', value: { items, hasMore } }) });
  it('a click on Task re-reads the list from the start in that order, and Load more continues it', async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(answer([choice('a')], true))
      .mockResolvedValueOnce(answer([choice('b')], true))
      .mockResolvedValueOnce(answer([choice('c')]));
    vi.stubGlobal('fetch', fetch);
    const m = mountComponent(SelectTask, { appId: 'app', open: true, onselect: vi.fn() }) as Mounted<any>; mounted.push(m); await tick(5);
    header(m, 'Task').click(); await tick(6);
    expect(fetch.mock.calls[1][0]).toContain('offset=0');
    expect(fetch.mock.calls[1][0]).toContain('sort=title&dir=asc');
    const more = [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Load more tasks')!;
    more.click(); await tick(5);
    expect(fetch.mock.calls[2][0]).toMatch(/offset=1&.*sort=title&dir=asc|sort=title&dir=asc.*offset=1|offset=1.*sort=title&dir=asc/);
  });
  it('a click on Handle (computed here) reads nothing', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(answer([choice('a')]));
    vi.stubGlobal('fetch', fetch);
    const m = mountComponent(SelectTask, { appId: 'app', open: true, onselect: vi.fn() }) as Mounted<any>; mounted.push(m); await tick(5);
    header(m, 'Handle').click(); await tick(5);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
