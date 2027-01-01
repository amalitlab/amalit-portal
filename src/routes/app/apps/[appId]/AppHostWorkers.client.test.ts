/**
 * portal#3323 — the host-by-worker view, mounted: the wording, the five host states, the cut list and the three
 * non-answers (empty, refused, failed).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import AppHostWorkers from './AppHostWorkers.svelte';
import type { HostWorkerRow, HostWorkersRead } from '$lib/host-workers/types';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const T = '2026-12-16T02:00:00Z';
const row = (o: Partial<HostWorkerRow> = {}): HostWorkerRow => ({
  workerId: 'w1', workerName: 'Gemma', workerUrn: null,
  placedHosts: [], placedHostsTotal: 0, placedHostsTruncated: false,
  registeredOnly: [], registeredOnlyTotal: 0, registeredOnlyTruncated: false, ...o,
});
const okRead = (items: HostWorkerRow[], total = items.length): HostWorkersRead => ({ kind: 'ok', page: { items, total, hasMore: false } });
function mountIt(read: HostWorkersRead, nav: unknown = null) {
  const m = mountComponent(AppHostWorkers as never, { read, nav });
  mounted.push(m as never);
  flushSync();
  return m.target;
}
const states = (t: HTMLElement) => [...t.querySelectorAll('[data-host-state]')].map((e) => [e.getAttribute('data-host-state'), e.textContent!.trim()]);

describe('the worker URN (#3487)', () => {
  const URN = 'hrn:worker:hadronmemory.com:hadron-dev-team:gemma';
  // The chip is the one element in a row that links by the worker's id and shows a URN, so it is a channel both the
  // present and the absent case can be read from (the control below proves it is reachable). portal#3697: by id, not by
  // the URN resolver, because the URN changes on rename; the name link beside it goes to the same page.
  const chips = (e: ParentNode) => [...e.querySelectorAll('a[href^="/app/workers/"]')].filter((a) => a.textContent!.includes('hadron-dev-team:'));
  it('shows the Urn chip under the worker name, once, and no raw id line', () => {
    const t = mountIt(okRead([row({ workerId: 'id-3487-xyz', workerUrn: URN })]));
    expect(chips(t)).toHaveLength(1);
    const text = t.textContent!;
    expect(text.split('hadron-dev-team:gemma').length - 1).toBe(1);
    // the bare id line is gone: the URN is the address now, and the id stays in the worker link's href only
    // (a distinctive id, since the cell's text runs together and a word-boundary match on a short one never fires)
    expect(text).not.toContain('id-3487-xyz');
    expect(t.querySelector('a[href="/app/workers/id-3487-xyz"]')).not.toBeNull();
    // the name comes first, the chip after it
    expect(text.indexOf('Gemma')).toBeLessThan(text.indexOf('hadron-dev-team:gemma'));
  });
  it('a null URN renders no chip, and nothing but the name link in the worker cell', () => {
    expect(chips(mountIt(okRead([row({ workerUrn: URN })])))).toHaveLength(1); // control: the channel is reachable
    const t = mountIt(okRead([row({ workerUrn: null })]));
    expect(chips(t)).toHaveLength(0);
    const link = t.querySelector('a[href="/app/workers/w1"]');
    expect(link?.textContent).toBe('Gemma');
    // no sibling of the name link: no placeholder, no empty wrapper, no bare id line
    expect(link!.parentElement!.children).toHaveLength(1);
  });
  it('a URN row and a null row side by side: only the URN row has a chip', () => {
    const t = mountIt(okRead([row({ workerUrn: URN }), row({ workerId: 'w2', workerName: 'Hugo', workerUrn: null })]));
    const rows = [...t.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    expect(chips(rows[0])).toHaveLength(1);
    expect(rows[0].textContent).toContain('hadron-dev-team:gemma');
    expect(chips(rows[1])).toHaveLength(0);
    expect(rows[1].textContent).not.toContain('hadron-dev-team');
  });
});

describe('the view', () => {
  it('links each worker to its page and says placed on / listed by, never running', () => {
    const t = mountIt(okRead([row()]));
    expect(t.querySelector('a[href="/app/workers/w1"]')?.textContent).toBe('Gemma');
    expect(t.textContent).toContain('Placed on');
    expect(t.textContent).toContain('Listed by');
    expect(t.textContent!.toLowerCase()).not.toContain('running');
  });

  it('tells the five host states apart', () => {
    const base = { hostId: 'h', label: 'H', family: 'claude' };
    const t = mountIt(okRead([row({
      placedHosts: [
        { ...base, hostId: 'p1', workdir: '/a', live: true, refreshedAt: T, lostAt: null },
        { ...base, hostId: 'p2', workdir: '/a', live: false, refreshedAt: T, lostAt: null },
        { ...base, hostId: 'p3', workdir: '/a', live: false, refreshedAt: T, lostAt: T },
        { ...base, hostId: 'p4', workdir: '/a', live: false, refreshedAt: null, lostAt: null },
      ], placedHostsTotal: 4,
      registeredOnly: [{ ...base, hostId: 'r1', live: false, refreshedAt: T, lostAt: T }], registeredOnlyTotal: 1,
    })]));
    const s = states(t);
    expect(s.map(([k]) => k)).toEqual(['live', 'not-live', 'lost', 'never-registered', 'lost-or-removed']);
    expect(s[1][1]).toBe('Not live, not yet marked lost');
    expect(s[2][1]).toMatch(/^Lost .+/);
    expect(s[4][1]).toMatch(/^Lost or removed .+/);
  });

  it('a listing-only host is not drawn as a fault, lost or removed included', () => {
    const t = mountIt(okRead([row({ registeredOnly: [
      { hostId: 'r', label: 'R', family: 'claude', live: true, refreshedAt: T, lostAt: null },
      { hostId: 'r2', label: 'R2', family: 'claude', live: false, refreshedAt: T, lostAt: T },
    ], registeredOnlyTotal: 2 })]));
    expect(t.querySelector('[role="alert"]')).toBeNull();
    expect(t.querySelector('.text-red-700')).toBeNull();
  });

  it('a cut host list says so with the real total', () => {
    const hosts = Array.from({ length: 50 }, (_, i) => ({ hostId: `h${i}`, label: `H${i}`, family: 'claude', live: true, refreshedAt: T, lostAt: null }));
    const t = mountIt(okRead([row({ registeredOnly: hosts, registeredOnlyTotal: 73, registeredOnlyTruncated: true })]));
    expect(t.textContent).toContain('The list is cut: 50 of 73 hosts shown.');
  });

  it('shows the real worker total beside the pager', () => {
    const t = mountIt(okRead([row()], 57), { offset: 0, count: 1, total: 57, previousHref: null, nextHref: '/x' });
    expect(t.textContent).toContain('of 57');
  });
});

describe('the worker column stays in view on a phone (#3358)', () => {
  it('pins the worker header and its cells at the start', () => {
    const t = mountIt(okRead([row()]));
    const th = [...t.querySelectorAll('th')].find((h) => h.textContent?.trim() === 'Worker')!;
    expect(th.classList).toContain('max-sm:left-0');
    const td = t.querySelector('tbody td')!;
    expect(td.classList).toContain('max-sm:sticky');
    expect(td.classList).toContain('max-sm:left-0');
    expect(t.querySelectorAll('tbody td.max-sm\\:sticky')).toHaveLength(1);
  });
});

describe('a page past the end', () => {
  it('says so instead of "no workers", and keeps the way back', () => {
    const nav = { offset: 40, count: 0, total: 25, firstHref: '/x?hostsOffset=0', previousHref: '/x?hostsOffset=20', nextHref: null };
    const t = mountIt(okRead([], 25), nav);
    expect(t.textContent).toContain('No workers on this page');
    expect(t.textContent).toContain('25 are placed or listed; go back to see them.');
    expect(t.textContent).not.toContain('The App has');
    expect(t.textContent).not.toContain('No worker is placed');
    expect(t.querySelector('a[href="/x?hostsOffset=20"]')?.textContent).toBe('Previous');
  });
  it('reads singular for one worker', () => {
    const t = mountIt(okRead([], 1), { offset: 20, count: 0, total: 1, previousHref: '/x', nextHref: null });
    expect(t.textContent).toContain('1 is placed or listed; go back to see it.');
    expect(t.textContent).not.toContain('1 workers');
  });
  it('an App with no workers at all still says so, with no pager', () => {
    const t = mountIt(okRead([], 0), { offset: 0, count: 0, total: 0, previousHref: null, nextHref: null });
    expect(t.textContent).toContain('No worker is placed');
    expect(t.textContent).not.toContain('No workers on this page');
  });
});

describe('the non-answers', () => {
  const text = (r: HostWorkersRead) => mountIt(r).textContent!.trim();
  it('empty, refused and failed read differently', () => {
    const empty = text(okRead([]));
    const refused = text({ kind: 'refused' });
    const failed = text({ kind: 'failed' });
    expect(new Set([empty, refused, failed]).size).toBe(3);
    expect(empty).toContain('No worker is placed');
  });
  it('the refusal does not say whether the App is missing or hidden', () => {
    const refused = text({ kind: 'refused' }).toLowerCase();
    expect(refused).not.toMatch(/exist|missing|not found|permission/);
  });
});
