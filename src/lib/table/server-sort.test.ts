/** portal#3340 — the pure half of server-side sort: which columns the server sorts, and the link that changes the sort. */
import { describe, expect, it } from 'vitest';
import { isServerColumn, parseServerSort, sortDirection, sortField, withServerSort } from './server-sort';
import { WORKLOG_SORT_COLUMNS, WORKLOG_SORT_PARAMS } from './server-sort-columns';

const COLUMNS = { updated: 'updatedAt', title: 'title' };
const q = (s: string) => new URLSearchParams(s);

describe('parseServerSort', () => {
  it('reads a sortable column and its direction, ascending by default', () => {
    expect(parseServerSort(q('sort=title&dir=desc'), COLUMNS)).toEqual({ id: 'title', desc: true });
    expect(parseServerSort(q('sort=title'), COLUMNS)).toEqual({ id: 'title', desc: false });
    expect(parseServerSort(q('sort=title&dir=sideways'), COLUMNS)).toEqual({ id: 'title', desc: false });
  });
  it('answers null for no sort, an unknown column, or a column the server cannot sort', () => {
    expect(parseServerSort(q(''), COLUMNS)).toBeNull();
    expect(parseServerSort(q('sort=priority&dir=asc'), COLUMNS)).toBeNull();
  });
  it('never takes an inherited property for a column (constructor, toString, __proto__)', () => {
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(parseServerSort(q(`sort=${id}`), COLUMNS)).toBeNull();
      expect(isServerColumn(id, COLUMNS)).toBe(false);
    }
  });
  it('reads a list’s own namespaced params and ignores the plain ones', () => {
    expect(parseServerSort(q('worklogSort=kind&worklogDir=desc'), WORKLOG_SORT_COLUMNS, WORKLOG_SORT_PARAMS)).toEqual({ id: 'kind', desc: true });
    expect(parseServerSort(q('sort=kind&dir=desc'), WORKLOG_SORT_COLUMNS, WORKLOG_SORT_PARAMS)).toBeNull();
  });
});

describe('sortField and sortDirection', () => {
  it('map the column to the server field and the direction to asc/desc', () => {
    expect(sortField({ id: 'updated', desc: true }, COLUMNS)).toBe('updatedAt');
    expect(sortField({ id: 'title', desc: false }, COLUMNS)).toBe('title');
    expect(sortDirection({ id: 'title', desc: true })).toBe('desc');
    expect(sortDirection({ id: 'title', desc: false })).toBe('asc');
  });
  it('refuse a column that is not the server’s, loudly, never sending undefined', () => {
    expect(() => sortField({ id: 'priority', desc: false }, COLUMNS)).toThrow(/not a column the server sorts/);
    expect(() => sortField({ id: 'constructor', desc: false }, COLUMNS)).toThrow(/not a column the server sorts/);
  });
});

describe('withServerSort', () => {
  it('sets the sort and drops the position, keeping everything else', () => {
    expect(withServerSort('/app/assets?tab=mine&page=3', { id: 'size', desc: true })).toBe('/app/assets?tab=mine&sort=size&dir=desc');
    expect(withServerSort('/x?offset=40&cursor=abc&q=1', { id: 'a', desc: false }, ['offset', 'cursor'])).toBe('/x?q=1&sort=a&dir=asc');
  });
  it('replaces an earlier sort, and clears it for null', () => {
    expect(withServerSort('/x?sort=a&dir=asc', { id: 'b', desc: true })).toBe('/x?sort=b&dir=desc');
    expect(withServerSort('/x?sort=a&dir=asc&page=2', null)).toBe('/x');
  });
  it('uses a list’s namespaced params without touching another list’s', () => {
    expect(withServerSort('/app/apps/a?tab=worklog&worklogOffset=20&sort=z', { id: 'tool', desc: false }, ['worklogOffset'], WORKLOG_SORT_PARAMS))
      .toBe('/app/apps/a?tab=worklog&sort=z&worklogSort=tool&worklogDir=asc');
  });
});
