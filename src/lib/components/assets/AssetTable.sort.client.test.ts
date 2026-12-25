/**
 * portal#3633 (P3 follow-up to #3629): the asset grid sorts through a mounted header click. File, Type, Size, Scan and
 * Uploaded ask the server (a navigation); Memory and Uploader are joined here and reorder the window, and a window
 * that is a cut of a longer list says so.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { clickHeader } from '$lib/test/sortHeader';
import type { AssetSummary } from '$lib/api/assetUpload';
import AssetTable from './AssetTable.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => resetNavigationCalls());
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const asset = (n: number, memory: string): AssetSummary => ({
  id: `a${n}`, memoryId: `m-${memory}`, urn: `hrn:asset:acme.com:${memory}:assets:a${n}`, filename: `file-${n}.md`, mimeType: 'text/markdown', sizeBytes: 100 * n,
  uploadedAt: `2026-08-0${n}T10:00:00.000Z`, uploadedBy: 'user-1', scanStatus: 'CLEAN', scanSignature: null, description: null, publicUrl: null,
  publicLinkEnabled: false, canManagePublicLink: false, publicLinkAvailable: false,
} as AssetSummary);
const rows = [asset(1, 'zeta'), asset(2, 'alpha'), asset(3, 'mid')];
function mount(over: Record<string, unknown> = {}) {
  const m = mountComponent(AssetTable as never, {
    assets: rows, showMemory: true, sort: { id: 'uploaded', desc: true }, sortHref: (s: { id: string; desc: boolean } | null) => (s ? `/x?sort=${s.id}&dir=${s.desc ? 'desc' : 'asc'}` : '/x'), ...over,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m); flushSync(); return m;
}
const names = (m: Mounted<Record<string, unknown>>) => [...m.target.querySelectorAll('tbody tr')].map((r) => r.textContent!.match(/assets:(a\d)/)?.[1]);
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => String(c.args[0]));

describe('AssetTable sort, mounted', () => {
  it('a server column asks the server and does not reorder the rows it holds', () => {
    const m = mount();
    clickHeader(m.target, 'File');
    expect(gotos()).toEqual(['/x?sort=filename&dir=asc']);
    expect(names(m)).toEqual(['a1', 'a2', 'a3']);
  });

  it('Memory is joined here: it reorders the window in the browser and never navigates', () => {
    const m = mount();
    clickHeader(m.target, 'Memory');
    expect(gotos()).toEqual([]);
    expect(names(m)).toEqual(['a2', 'a3', 'a1']);
  });

  it('a cut list says "in this order" under a server sort, and "sorted within" once Memory reorders the window', () => {
    const m = mount({ truncation: { shown: 3, total: 40 } });
    expect(m.target.textContent).toContain('Showing the first 3 of 40 files in this order.');
    expect(m.target.textContent).not.toContain('Sorted within');
    clickHeader(m.target, 'Memory');
    expect(m.target.textContent).not.toContain('in this order');
    expect(m.target.textContent).toContain('Showing the first 3 of 40 files.');
    expect(m.target.textContent).toContain('Sorted within this page');
  });

  it('a list that is not cut says nothing either way', () => {
    const m = mount();
    clickHeader(m.target, 'Memory');
    expect(m.target.textContent).not.toContain('Sorted within');
    expect(m.target.textContent).not.toContain('Showing the first');
  });

  it('a server column cycled past descending turns over; the grid never offers "no sort"', () => {
    const m = mount({ sort: { id: 'filename', desc: false } });
    clickHeader(m.target, 'File');
    expect(gotos()).toEqual(['/x?sort=filename&dir=desc']);
  });

  it('a computed column keeps turning over, ascending and descending: a third click does not drop the sort', () => {
    const m = mount();
    clickHeader(m.target, 'Memory'); clickHeader(m.target, 'Memory'); clickHeader(m.target, 'Memory');
    expect(names(m)).toEqual(['a2', 'a3', 'a1']);
    expect(gotos()).toEqual([]);
  });
});
