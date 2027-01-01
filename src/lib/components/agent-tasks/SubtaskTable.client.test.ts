/**
 * portal#3826 — the Sub tasks table's lifecycle lane: the server searches and pages the whole set, a slow answer for an
 * older search never lands over a newer one, and a failed read is said, not shown as an empty list.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import SubtaskTable from './SubtaskTable.svelte';

const mounted: { unmount: () => void }[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const basePath = '/app/apps/app-1';
const row = (n: number, title = `Child ${n}`) => ({
  id: `c${n}`, handle: `AT48.${n}`, title, status: 'PENDING', queued: false, waitingOnChildren: false, blocked: false, isProject: false,
  parentTaskId: 't0', assignee: null as { id: string; kind: string; name: string; urn: string | null } | null, updatedAt: '2027-01-01T10:00:00Z', createdAt: '2027-01-01T09:00:00Z',
});
const ok = (items: ReturnType<typeof row>[], total: number, offset = 0, text = '') => ({
  kind: 'ok' as const, value: { items, total, hasMore: offset + items.length < total, offset, pageSize: 10, text },
});
const reply = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
function deferred() {
  let resolve!: (value: Response) => void;
  return { promise: new Promise<Response>((r) => { resolve = r; }), resolve: (body: unknown) => resolve(reply(body)) };
}
function setup(initial: unknown, taskId = 't0') {
  const props = reactiveProps({ initial, appId: 'app-1', taskId, basePath });
  const m = mountComponent(SubtaskTable as never, props as never);
  mounted.push(m);
  return { ...m, props };
}
const search = (m: { target: HTMLElement }) => m.target.querySelector<HTMLInputElement>('input[type="search"]')!;
const type = async (m: { target: HTMLElement }, text: string) => {
  const input = search(m);
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await tick();
};
const pageRows = Array.from({ length: 10 }, (_, i) => row(i + 1));

describe('SubtaskTable (portal#3826)', () => {
  it('shows a page of the children as rows with a handle link, and the page size and the total', () => {
    const m = setup(ok(pageRows, 18));
    expect(m.target.querySelectorAll('tbody tr, [role="row"]').length).toBeGreaterThanOrEqual(10);
    expect(m.target.querySelector<HTMLAnchorElement>('a[href="/app/apps/app-1/tasks/AT48.1"]')).not.toBeNull();
    expect(m.target.querySelector('[data-testid="subtasks-count"]')!.textContent).toContain('1–10 of 18, 10 per page');
  });

  it('a task with no children says so plainly and draws no table or search', () => {
    const m = setup(ok([], 0));
    expect(m.target.querySelector('[data-testid="no-subtasks"]')).not.toBeNull();
    expect(m.target.querySelector('input[type="search"]')).toBeNull();
    expect(m.target.querySelector('[data-testid="subtasks-table"]')).toBeNull();
  });

  it('a search asks the server, over the whole set, and shows its total', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn().mockResolvedValue(reply(ok([row(3, 'Merge it')], 1, 0, 'merge')));
    vi.stubGlobal('fetch', fetcher);
    const m = setup(ok(pageRows, 18));
    await type(m, 'merge');
    await vi.advanceTimersByTimeAsync(400);
    await tick(3);
    expect(fetcher.mock.calls[0][0]).toBe('/app/apps/app-1/tasks/t0/children?offset=0&q=merge');
    expect(m.target.textContent).toContain('Merge it');
    expect(m.target.querySelector('[data-testid="subtasks-count"]')!.textContent).toContain('1–1 of 1');
  });

  it('no match says which search matched nothing, and keeps the search box', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(ok([], 0, 0, 'zzz'))));
    const m = setup(ok(pageRows, 18));
    await type(m, 'zzz');
    await vi.advanceTimersByTimeAsync(400);
    await tick(3);
    expect(m.target.querySelector('[data-testid="no-subtask-matches"]')!.textContent).toContain('zzz');
    expect(search(m)).not.toBeNull();
  });

  it('Next reads the following page at offset 10; Previous is off on the first page', async () => {
    const fetcher = vi.fn().mockResolvedValue(reply(ok([row(11), row(12)], 18, 10)));
    vi.stubGlobal('fetch', fetcher);
    const m = setup(ok(pageRows, 18));
    const [prev, next] = Array.from(m.target.querySelectorAll<HTMLButtonElement>('button')).filter((b) => ['Previous', 'Next'].includes(b.textContent!.trim()));
    expect(prev.disabled).toBe(true);
    next.click();
    await tick(8);
    expect(fetcher.mock.calls[0][0]).toBe('/app/apps/app-1/tasks/t0/children?offset=10&q=');
    expect(m.target.querySelector('[data-testid="subtasks-count"]')!.textContent).toContain('11–12 of 18');
  });

  it('a slow answer for an older search never lands over a newer one', async () => {
    vi.useFakeTimers();
    const slow = deferred();
    const fast = reply(ok([row(5, 'Newer result')], 1, 0, 'new'));
    const fetcher = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce(fast);
    vi.stubGlobal('fetch', fetcher);
    const m = setup(ok(pageRows, 18));
    await type(m, 'old');
    await vi.advanceTimersByTimeAsync(400);
    await type(m, 'new');
    await vi.advanceTimersByTimeAsync(400);
    await tick(3);
    slow.resolve(ok([row(9, 'Older result')], 1, 0, 'old'));
    await tick(8);
    expect(m.target.textContent).toContain('Newer result');
    expect(m.target.textContent).not.toContain('Older result');
  });

  it('a failed read says so and keeps the rows it had', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) } as Response));
    const m = setup(ok(pageRows, 18));
    await type(m, 'x');
    await vi.advanceTimersByTimeAsync(400);
    await tick(3);
    expect(m.target.querySelector('[role="alert"]')!.textContent).toContain('Couldn’t load the sub tasks');
    expect(m.target.textContent).toContain('Child 1');
  });

  it('a task change without a fresh read is unknown, never the old task’s rows', async () => {
    const m = setup(ok(pageRows, 18));
    const stale = m.props.initial;
    m.props.taskId = 't9';
    // Same read object: the loader did not answer for the new task.
    m.props.initial = stale;
    await tick(3);
    expect(m.target.textContent).toContain('Couldn’t load the sub tasks');
    expect(m.target.textContent).not.toContain('Child 1');
  });
  // Blind review P2: the endpoint answers a timeout or a refused read as HTTP 200 with a non-ok kind.
  it.each([{ kind: 'failed' }, { kind: 'invalid-search' }, { kind: 'not-participant' }])('a 200 answer of %o is a failed read: the rows and the search box stay', async (body) => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(body)));
    const m = setup(ok(pageRows, 18));
    await type(m, 'x');
    await vi.advanceTimersByTimeAsync(400);
    await tick(8);
    expect(m.target.querySelector('[role="alert"]')!.textContent).toContain('Couldn’t load the sub tasks');
    expect(m.target.textContent).toContain('Child 1');
    expect(search(m)).not.toBeNull();
  });

  // Local review F2: paging during a search must carry the search.
  it('Next during a search carries the search term', async () => {
    const fetcher = vi.fn().mockResolvedValue(reply(ok([row(11)], 12, 10, 'child')));
    vi.stubGlobal('fetch', fetcher);
    const m = setup(ok(pageRows, 12, 0, 'child'));
    const next = Array.from(m.target.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent!.trim() === 'Next')!;
    next.click();
    await tick(8);
    expect(fetcher.mock.calls[0][0]).toBe('/app/apps/app-1/tasks/t0/children?offset=10&q=child');
  });

  // Blind review P3: a reload of the page data (invalidateAll) for the same task is not a new task.
  it('a fresh first page for the same task keeps the search the reader is in the middle of', async () => {
    const m = setup(ok([row(3, 'Merge it')], 1, 0, 'merge'));
    m.props.initial = ok(pageRows, 18);
    await tick(3);
    expect(m.target.textContent).toContain('Merge it');
    expect(m.target.querySelector('[data-testid="subtasks-count"]')!.textContent).toContain('1–1 of 1');
  });

  it('announces the count and page changes politely', () => {
    const m = setup(ok(pageRows, 18));
    const count = m.target.querySelector('[data-testid="subtasks-count"]')!;
    expect(count.getAttribute('role')).toBe('status');
    expect(count.getAttribute('aria-live')).toBe('polite');
  });
  // portal#3826 visual check at 390 px: five columns scrolled sideways and cut every title. On a phone the table is one
  // cell wide: Handle, Status, Assignee and Idle are hidden by CSS and ride in the title cell, visible only below sm.
  it('on a phone each row folds its handle, status and idle time into the title cell', () => {
    const m = setup(ok([{ ...row(1), assignee: { id: 'w1', kind: 'WORKER', name: 'Dara', urn: null } }], 1));
    const facts = m.target.querySelector('[data-testid="subtask-phone-facts"]')!;
    expect(facts.className).toContain('sm:hidden');
    expect(facts.textContent).toContain('Pending');
    expect(facts.textContent).toContain('Dara');
    expect(facts.querySelector('time')).not.toBeNull();
    expect(facts.closest('td, [role="cell"]')!.textContent).toContain('Child 1');
    expect(m.target.querySelector('span.sm\\:hidden a[href="/app/apps/app-1/tasks/AT48.1"]')).not.toBeNull();
  });
});
