/**
 * portal#3633 (P3 follow-up to #3629): the worklog sorts through a mounted header click. When, Action, Kind, Tool and
 * Model ask the server; Worker, Artifact and Worker session are computed here and order the page the grid holds, which
 * a page of a longer worklog says.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { clickHeader } from '$lib/test/sortHeader';
import type { TeamWorkItem } from '$lib/types';
import WorklogTable from './WorklogTable.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => resetNavigationCalls());
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const item = (n: number, workerName: string): TeamWorkItem => ({
  nodeId: `n${n}`, sessionId: `s${n}`, workerName, workerId: `w${n}`, tool: 'github', kind: 'pr', ref: `acme/x#${n}`, action: 'merged',
  at: `2026-09-0${n}T08:00:00.000Z`, detail: null, model: null,
} as TeamWorkItem);
const items = [item(1, 'Zed'), item(2, 'Ann'), item(3, 'Mo')];
const page = { offset: 0, count: 3, total: 90, previousHref: null, nextHref: '/w?offset=3' };
function mount(over: Record<string, unknown> = {}) {
  const m = mountComponent(WorklogTable as never, {
    items, total: 90, listKey: 'test:worklog', serverPage: page, sort: { id: 'at', desc: true },
    sortHref: (s: { id: string; desc: boolean } | null) => (s ? `/w?sort=${s.id}&dir=${s.desc ? 'desc' : 'asc'}` : '/w'), ...over,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m); flushSync(); return m;
}
const order = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('tbody tr')].map((r) => r.textContent!.match(/(Zed|Ann|Mo)\b/)?.[1]);
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => String(c.args[0]));

describe('WorklogTable sort, mounted', () => {
  it('a server column asks the server and leaves the rows as sent', () => {
    const m = mount();
    clickHeader(m.target, 'Action');
    expect(gotos()).toEqual(['/w?sort=action&dir=asc']);
    expect(order(m)).toEqual(['Zed', 'Ann', 'Mo']);
  });

  it('Worker is computed here: it reorders the page in the browser, never navigates, and says so', () => {
    const m = mount();
    expect(m.target.textContent).not.toContain('Sorted within this page');
    clickHeader(m.target, 'Worker');
    expect(gotos()).toEqual([]);
    expect(order(m)).toEqual(['Ann', 'Mo', 'Zed']);
    expect(m.target.textContent).toContain('Sorted within this page');
    // A <p> inside a <p> is split by the HTML parser on a server render, so the page hydrates against other markup.
    expect(m.target.querySelector('p p')).toBeNull();
    expect(m.target.querySelector('[data-sorted-within]')!.parentElement!.tagName).not.toBe('P');
  });

  it('a worklog that is not paged (the whole list is on screen) has no window to name', () => {
    const m = mount({ serverPage: undefined, total: 3 });
    clickHeader(m.target, 'Worker');
    expect(m.target.textContent).not.toContain('Sorted within this page');
  });

  it('a server column cycled past descending turns over; the grid never offers "no sort"', () => {
    const m = mount({ sort: { id: 'action', desc: false } });
    clickHeader(m.target, 'Action');
    expect(gotos()).toEqual(['/w?sort=action&dir=desc']);
  });

  it('a computed column keeps turning over, ascending and descending: a third click does not drop the sort', () => {
    const m = mount();
    clickHeader(m.target, 'Worker'); clickHeader(m.target, 'Worker'); clickHeader(m.target, 'Worker');
    expect(order(m)).toEqual(['Ann', 'Mo', 'Zed']);
    expect(gotos()).toEqual([]);
  });
});
