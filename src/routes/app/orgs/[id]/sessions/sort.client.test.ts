/**
 * portal#3633 (P3 follow-up to #3629): the Sessions page sorts through a mounted header click. Started, Type, Turns and
 * Errors ask the server; Summary, Worker, Model, Duration and Tokens are computed here and order the page the grid
 * holds, which a page of a longer list says.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { clickHeader } from '$lib/test/sortHeader';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => resetNavigationCalls());
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const session = (n: number, tokens: number) => ({
  id: `s${n}`, type: 'agent', appId: null, repo: null, branch: null, llmModel: 'm', summary: `Summary ${n}`, inputTokens: tokens, outputTokens: 0,
  turnCount: n, errorCount: 0, startedAt: `2026-09-0${n}T08:00:00.000Z`, endedAt: null, worker: null,
});
const sessions = [session(1, 300), session(2, 100), session(3, 200)];
function mount(over: Record<string, unknown> = {}) {
  const data = { org: { id: 'o1', name: 'Acme' }, sessions, pageNum: 1, hasMore: true, sort: { id: 'startedAt', desc: true }, ...over };
  const m = mountComponent(Page as never, { data } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m); flushSync(); return m;
}
const order = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('tbody tr')].map((r) => r.textContent!.match(/Summary (\d)/)?.[1]);
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => String(c.args[0]));

describe('Sessions page sort, mounted', () => {
  it('a server column asks the server and leaves the rows as sent', () => {
    const m = mount();
    clickHeader(m.target, 'Turns');
    expect(gotos()).toHaveLength(1);
    expect(gotos()[0]).toContain('sort=turnCount');
    expect(order(m)).toEqual(['1', '2', '3']);
  });

  it('Tokens is computed here: it reorders the page in the browser, never navigates, and says so', () => {
    const m = mount();
    expect(m.target.textContent).not.toContain('Sorted within this page');
    clickHeader(m.target, 'Tokens');
    expect(gotos()).toEqual([]);
    expect(order(m)).toEqual(['1', '3', '2']) // a number column opens descending;
    expect(m.target.textContent).toContain('Sorted within this page');
  });

  it('the only page of the list has no window to name', () => {
    const m = mount({ hasMore: false });
    clickHeader(m.target, 'Tokens');
    expect(m.target.textContent).not.toContain('Sorted within this page');
  });

  it('a computed column keeps turning over, descending and ascending: a third click does not drop the sort', () => {
    const m = mount();
    clickHeader(m.target, 'Tokens'); clickHeader(m.target, 'Tokens'); clickHeader(m.target, 'Tokens');
    expect(order(m)).toEqual(['1', '3', '2']);
    expect(gotos()).toEqual([]);
  });
});
