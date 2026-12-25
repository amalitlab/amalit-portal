/**
 * portal#3340 (blind review of #3629): the table side of server sort, in the cases a header click alone does not reach —
 * a grid with no server list behind it, a saved view restored over the link, and the default order chosen on purpose.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createServerSort } from './createServerSort.svelte';
import type { ServerSort } from './server-sort';

const COLUMNS = { title: 'title', updated: 'updatedAt' };
const DEFAULT: ServerSort = { id: 'updated', desc: true };
const view = (sorting: { id: string; desc: boolean }[]) => ({ sorting, columnFilters: [], globalFilter: '', columnVisibility: {}, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 20 } });

function make(over: { served?: ServerSort | null; atPosition?: boolean; columns?: Record<string, string> } = {}) {
  const go = vi.fn();
  let served: ServerSort | null = over.served ?? null;
  const href = vi.fn((s: ServerSort | null) => (s ? `/x?sort=${s.id}&dir=${s.desc ? 'desc' : 'asc'}` : '/x'));
  const sort = createServerSort({ columns: over.columns ?? COLUMNS, served: () => served, fallback: DEFAULT, href, go, atPosition: () => over.atPosition ?? false });
  return { sort, go, href, setServed: (s: ServerSort | null) => { served = s; } };
}
beforeEach(() => vi.clearAllMocks());

describe('a grid with no server list behind it (no sortable columns)', () => {
  it('sorts in the browser: it shows the sort, leaves manual sorting off, and never navigates', () => {
    const { sort, go, href } = make({ columns: {} });
    expect(sort.manualSorting).toBe(false);
    sort.onSortingChange([{ id: 'title', desc: false }]);
    expect(sort.sorting).toEqual([{ id: 'title', desc: false }]);
    expect(sort.manualSorting).toBe(false);
    expect(go).not.toHaveBeenCalled();
    expect(href).not.toHaveBeenCalled();
  });
  it('clearing the sort does not throw and does not navigate', () => {
    const { sort, go } = make({ columns: {} });
    sort.onSortingChange([{ id: 'title', desc: true }]);
    expect(() => sort.onSortingChange([])).not.toThrow();
    expect(sort.sorting).toEqual([]);
    expect(go).not.toHaveBeenCalled();
  });
  it('a saved view applies in the browser too, including an empty one', () => {
    const { sort, go } = make({ columns: {} });
    expect(() => sort.meta.applyServerView(view([{ id: 'title', desc: false }]) as never)).not.toThrow();
    expect(() => sort.meta.applyServerView(view([]) as never)).not.toThrow();
    expect(go).not.toHaveBeenCalled();
  });
});

describe('restoring a saved view automatically', () => {
  it('never overrides a sort the link carries', () => {
    const { sort, go } = make({ served: { id: 'title', desc: false } });
    sort.meta.applyServerView(view([{ id: 'updated', desc: false }]) as never, { initial: true });
    expect(go).not.toHaveBeenCalled();
  });
  it('never drops the page the reader is on', () => {
    const { sort, go } = make({ atPosition: true });
    sort.meta.applyServerView(view([{ id: 'title', desc: false }]) as never, { initial: true });
    expect(go).not.toHaveBeenCalled();
  });
  it('an empty saved sort is the default order: it does not navigate to a link without a page', () => {
    const { sort, go } = make();
    sort.meta.applyServerView(view([]) as never, { initial: true });
    expect(go).not.toHaveBeenCalled();
  });
  it('control: a saved sort on a plain link at page 1 is applied', () => {
    const { sort, go } = make();
    sort.meta.applyServerView(view([{ id: 'title', desc: false }]) as never, { initial: true });
    expect(go).toHaveBeenCalledWith('/x?sort=title&dir=asc');
  });
  it('resetting a view (not automatic) while a sort is on goes back to the clean link', () => {
    const { sort, go } = make({ served: { id: 'title', desc: false } });
    sort.meta.applyServerView(view([]) as never);
    expect(go).toHaveBeenCalledWith('/x');
  });
});

describe('choosing the default order on purpose', () => {
  it('stays in the link, so the next page and a reload do not read it as "chose nothing"', () => {
    const { sort, go } = make({ served: { id: 'title', desc: false } });
    sort.onSortingChange([{ id: 'updated', desc: true }]);
    expect(go).toHaveBeenCalledWith('/x?sort=updated&dir=desc');
  });
  it('a text column cycling to "none" turns the sort over instead of landing on the order already shown', () => {
    const { sort, go } = make({ served: null });
    sort.onSortingChange([]); // the default (updated, newest first) is on screen; the grid asks for none
    expect(go).toHaveBeenCalledWith('/x?sort=updated&dir=asc');
  });
  it('control: a sort from the other direction is passed through unchanged', () => {
    const { sort, go } = make({ served: { id: 'title', desc: false } });
    sort.onSortingChange([{ id: 'title', desc: true }]);
    expect(go).toHaveBeenCalledWith('/x?sort=title&dir=desc');
  });
});

describe('a browser-side sort on a computed column cycling to none', () => {
  it('hands the order back to the server without leaving the page or dropping the served sort', () => {
    const { sort, go } = make({ served: { id: 'title', desc: false }, atPosition: true });
    sort.onSortingChange([{ id: 'priority', desc: false }]); // computed: sorts the page
    expect(sort.manualSorting).toBe(false);
    sort.onSortingChange([]);
    expect(go).not.toHaveBeenCalled();
    expect(sort.manualSorting).toBe(true);
    expect(sort.sorting).toEqual([{ id: 'title', desc: false }]);
  });
});

describe('reset', () => {
  it('forgets a browser-side sort and hands the order back to the server', () => {
    const { sort } = make();
    sort.onSortingChange([{ id: 'priority', desc: false }]);
    expect(sort.manualSorting).toBe(false);
    sort.reset();
    expect(sort.manualSorting).toBe(true);
    expect(sort.sorting).toEqual([{ id: 'updated', desc: true }]);
  });
});
