/**
 * portal#3633 (P3 follow-up to #3629): the usage grid. Time, Type and Model ask the server; Node and Tokens are
 * computed here and order the window the grid holds, which a capped read says.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { clickHeader } from '$lib/test/sortHeader';
import UsageEventsTable from './UsageEventsTable.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => resetNavigationCalls());
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const ev = (n: number, tokens: number) => ({ id: `e${n}`, type: 'READ', nodeLoc: `loc-${n}`, appId: null, sessionId: null, model: 'm', tokensIn: tokens, tokensOut: 0, createdAt: `2026-09-0${n}T08:00:00.000Z` });
function mount(over: Record<string, unknown> = {}) {
  const m = mountComponent(UsageEventsTable as never, {
    events: [ev(1, 300), ev(2, 100), ev(3, 200)], listKey: 'test:usage', sort: { id: 'createdAt', desc: true },
    sortHref: (s: { id: string; desc: boolean } | null) => (s ? `/u?sort=${s.id}&dir=${s.desc ? 'desc' : 'asc'}` : '/u'), ...over,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m); flushSync(); return m;
}
const order = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('tbody tr')].map((r) => r.textContent!.match(/loc-(\d)/)?.[1]);
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => String(c.args[0]));

describe('UsageEventsTable sort, mounted', () => {
  it('a server column asks the server and leaves the rows as sent', () => {
    const m = mount({ capped: true });
    clickHeader(m.target, 'Model');
    expect(gotos()).toEqual(['/u?sort=model&dir=asc']);
    expect(order(m)).toEqual(['1', '2', '3']);
    expect(m.target.textContent).not.toContain('Sorted within this page');
  });
  it('Tokens is computed here: a capped read says the sort orders the window only', () => {
    const m = mount({ capped: true });
    clickHeader(m.target, 'Tokens');
    expect(gotos()).toEqual([]);
    expect(order(m)).toEqual(['1', '3', '2']);
    expect(m.target.textContent).toContain('Sorted within this page');
  });
  it('a read that is not capped is the whole list: nothing to name', () => {
    const m = mount();
    clickHeader(m.target, 'Tokens');
    expect(m.target.textContent).not.toContain('Sorted within this page');
  });
  it('a computed column keeps turning over: a third click does not drop the sort', () => {
    const m = mount();
    clickHeader(m.target, 'Tokens'); clickHeader(m.target, 'Tokens'); clickHeader(m.target, 'Tokens');
    expect(order(m)).toEqual(['1', '3', '2']);
  });
});
