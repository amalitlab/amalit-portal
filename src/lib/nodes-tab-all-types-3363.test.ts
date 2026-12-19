/**
 * portal#3363: the Nodes tab's All types choice. It is one allow-listed flag end to end: the chip, the door's query
 * string, the saved view and the findNodes read. It never travels with named types (the server refuses the two
 * together), and the Instructions view ignores it as it ignores a leftover type chip.
 */
import { describe, expect, it, vi } from 'vitest';
import { NO_CRITERIA, hasCriteria, tableQuery } from '$lib/nodes-tab-client';
import { criteriaToServerView, readViewCriteria } from '$lib/nodes-tab-views';
import { parsePageQuery, readTablePage } from '$lib/server/nodes-tab-pages';
import type { SavedView } from '$lib/table/savedView';
import { NODES_SEARCH_PAGE_QUERY } from '$lib/server/queries';

const parse = (qs: string) => parsePageQuery(new URL(`http://x/nodes/page?offset=0&${qs}`), 'u1');
const asView = (c: typeof NO_CRITERIA): SavedView => ({
  ...criteriaToServerView(c), globalFilter: '', columnVisibility: {}, columnOrder: [], columnSizing: {}, pagination: { pageIndex: 0, pageSize: 25 },
});

describe('portal#3363: Nodes tab, All types', () => {
  it('is a criterion of its own, carried in the door query', () => {
    const c = { ...NO_CRITERIA, allTypes: true };
    expect(hasCriteria(c)).toBe(true);
    expect(tableQuery(c)).toBe('&alltypes=1');
    expect(tableQuery(NO_CRITERIA)).toBe('');
  });

  it('the door turns it into allNodeTypes and names no type', () => {
    expect(parse('alltypes=1')).toEqual({ allNodeTypes: true });
  });

  it('the door refuses it with named types, a repeated flag or any other value', () => {
    expect(parse('alltypes=1&type=info')).toBeNull();
    expect(parse('alltypes=1&alltypes=1')).toBeNull();
    expect(parse('alltypes=yes')).toBeNull();
    expect(parse('alltypes=0')).toBeNull();
  });

  it('the Instructions view ignores it and names its class alone', () => {
    expect(parse('class=instructions&alltypes=1')).toEqual({ nodeTypes: ['system'] });
  });

  it('is sent to findNodes as allNodeTypes only when chosen', async () => {
    const request = vi.fn(async () => ({ findNodes: { hits: [] } }));
    const client = { request } as never;
    await readTablePage(client, 'm1', 0, { allNodeTypes: true });
    await readTablePage(client, 'm1', 0, { nodeTypes: ['info'] });
    const [first, second] = request.mock.calls.map((c) => (c as unknown[])[1] as Record<string, unknown>);
    expect(first.allNodeTypes).toBe(true);
    expect('allNodeTypes' in second).toBe(false);
    expect(NODES_SEARCH_PAGE_QUERY).toContain('allNodeTypes: $allNodeTypes');
  });

  it('survives a saved view, and a hand-edited view cannot pair it with named types', () => {
    const types = ['info', 'reference'];
    expect(readViewCriteria(asView({ ...NO_CRITERIA, allTypes: true }), types).criteria.allTypes).toBe(true);
    const both = { ...asView({ ...NO_CRITERIA, types: ['info'] }), columnFilters: [{ id: 'types', value: ['info'] }, { id: 'allTypes', value: true }] };
    const out = readViewCriteria(both as SavedView, types).criteria;
    expect(out.types).toEqual(['info']);
    expect(out.allTypes).toBe(false);
    const junk = { ...asView(NO_CRITERIA), columnFilters: [{ id: 'allTypes', value: 'true' }] };
    expect(readViewCriteria(junk as SavedView, types).criteria.allTypes).toBe(false);
  });
});
