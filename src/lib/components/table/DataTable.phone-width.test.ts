/** #1954 — the phone width decision is carried by the server-rendered markup
 * itself (custom properties + `max-sm:` utilities), so a phone gets correct
 * column widths at FIRST PAINT. The pre-#1954 component decided phone-ness in
 * a client effect that started `false`, so SSR shipped desktop widths and the
 * phone saw an action-column width flash at hydration — exactly what this
 * file pins out. A server render has no viewport: if the phone width is not
 * IN the markup, no later JavaScript can make the first paint right.
 *
 * Node lane on purpose — SSR markup is the contract (#1801's numbers: a
 * single-column fit table collapses to 100%; a restored sticky end column is
 * clamped to 170px on the phone only, desktop keeps live TanStack sizing).
 */
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Harness from '$lib/test/DataTableFitOnPhoneHarness.svelte';

function html(props: Record<string, unknown>): string {
  return render(Harness, { props }).body;
}

describe('DataTable phone width in SSR markup', () => {
  it('ships both widths for a single-column fitOnPhone table', () => {
    const body = html({ fitOnPhone: true });
    expect(body).toContain('--table-desktop-w: max(100%, 1600px)');
    expect(body).toContain('--phone-table-w: 100%');
    expect(body).toContain('w-[var(--table-desktop-w)]');
    expect(body).toContain('max-sm:w-[var(--phone-table-w)]');
    // The one visible column's header collapses too — header width matters
    // (a 100% table under a 1600px header still forces the old width).
    expect(body).toContain('max-sm:w-full');
  });

  it('clamps a restored sticky end column on the phone and keeps desktop sizing', () => {
    const body = html({ multiColumn: true, stickyEndColumn: 'second' });
    expect(body).toContain('--table-desktop-w: max(100%, 2000px)');
    // 2000 − (400 − 170): the restored excess no longer covers the viewport.
    expect(body).toContain('--phone-table-w: max(100%, 1770px)');
    expect(body).toContain('--phone-end-w: 170px');
    expect(body).toContain('max-sm:w-[var(--phone-end-w)]');
  });

  it('clamps the phone width subtraction at zero for a sub-clamp restored size', () => {
    // A saved view applies columnSizing raw, with no minSize floor, so a
    // stale or hand-edited view can restore an end column BELOW the 170
    // clamp (100 here). The subtraction clamps at zero instead of going
    // negative — an unclamped 100 − 170 would inflate the phone table to
    // 1770px, defeating the clamp. The RENDERED end-column width keeps its
    // flat 170 floor by design (#1950: the pinned cell stays reachable on
    // the phone independent of saved state; min(size, 170) was considered
    // and declined in the #1973 review), so the floor, not the raw restore,
    // is what the phone renders.
    const body = html({ multiColumn: true, stickyEndColumn: 'second', secondSize: 100 });
    expect(body).toContain('--table-desktop-w: max(100%, 1700px)');
    expect(body).toContain('--phone-table-w: max(100%, 1700px)');
    expect(body).toContain('--phone-end-w: 170px');
    expect(body).not.toContain('1770px');
  });

  it('gives the phone sticky end cell a base stacking level above opacity contexts (#1996)', () => {
    // A neighbouring cell's `opacity` content is its own stacking context; a
    // z-auto sticky cell paints under it and loses the pointer. The native
    // proof is scripts/test-ai-config-row-menu.mjs; this keeps the class from
    // being dropped. It stays below the header (z-10) and the open-menu z-30.
    const body = html({ multiColumn: true, stickyEndColumn: 'second' });
    expect(body).toContain('max-sm:z-[1]');
  });

  it('keeps a multi-column fitOnPhone table on TanStack sizing at every width', () => {
    const body = html({ fitOnPhone: true, multiColumn: true });
    // Phone width equals desktop width: the fit is a single-column opt-in,
    // enforced in the derived state, not by the viewport.
    expect(body).toContain('--phone-table-w: max(100%, 2000px)');
    expect(body).not.toContain('max-sm:w-full');
  });

  // Class tokens of every <th>/<td>, so a test names what a cell carries rather than matching a run of text.
  const cells = (body: string, tag: 'th' | 'td') => [...body.matchAll(new RegExp(`<${tag}[^>]*?class="([^"]*)"`, 'g'))].map((m) => m[1].split(/\s+/).filter(Boolean));

  it('pins a sticky start column on the phone only: one header, its cells, all behind max-sm (#3358)', () => {
    const body = html({ multiColumn: true, stickyStartColumn: 'name' });
    const [first, second] = cells(body, 'th');
    expect(first).toEqual(expect.arrayContaining(['max-sm:left-0', 'max-sm:z-20']));
    expect(second).not.toContain('max-sm:left-0');
    const [firstCell, secondCell] = cells(body, 'td');
    expect(firstCell).toEqual(expect.arrayContaining(['max-sm:sticky', 'max-sm:left-0', 'max-sm:z-[1]', 'max-sm:bg-inherit']));
    expect(secondCell).not.toContain('max-sm:sticky');
    // Desktop is untouched: no unprefixed left-0 or extra sticky on any header or cell (the header is already `sticky top-0`).
    for (const tokens of [...cells(body, 'th'), ...cells(body, 'td')]) expect(tokens).not.toContain('left-0');
    expect(cells(body, 'td').flat().filter((t) => t === 'sticky')).toEqual([]);
  });

  it('raises the pinned start cell above its neighbours while it is focused or holds an open menu (#3358)', () => {
    const [firstCell] = cells(html({ multiColumn: true, stickyStartColumn: 'name' }), 'td');
    expect(firstCell).toEqual(expect.arrayContaining(['max-sm:focus-within:z-30', 'max-sm:has-[[data-menu-open]]:z-30']));
  });

  it('pins nothing at the start when no start column is named (#3358)', () => {
    const body = html({ multiColumn: true });
    expect(body).not.toContain('max-sm:left-0');
  });

  it('leaves a column that is also the sticky end column to the end rule, in header and cells (#3358)', () => {
    const body = html({ multiColumn: true, stickyEndColumn: 'second', stickyStartColumn: 'second' });
    const [, th] = cells(body, 'th');
    expect(th.filter((t) => t === 'max-sm:left-0')).toHaveLength(1);
    expect(th.filter((t) => t === 'max-sm:z-20')).toHaveLength(1);
    const [, td] = cells(body, 'td');
    expect(td.filter((t) => t === 'max-sm:sticky')).toHaveLength(1);
    expect(td.filter((t) => t === 'max-sm:bg-inherit')).toHaveLength(1);
  });

  it('caps a widened start column on the phone, and the phone table with it, but keeps desktop sizing (#3358)', () => {
    // A column resized wide must not fill the 356px phone scroller and hide every other column.
    const body = html({ multiColumn: true, stickyStartColumn: 'name', firstSize: 400 });
    expect(body).toContain('--table-desktop-w: max(100%, 800px)');
    expect(body).toContain('--phone-start-w: 180px');
    // 800 - (400 - 180): the excess no longer widens the phone table.
    expect(body).toContain('--phone-table-w: max(100%, 580px)');
    expect(cells(body, 'th')[0]).toContain('max-sm:w-[var(--phone-start-w)]');
    expect(cells(body, 'th')[1]).not.toContain('max-sm:w-[var(--phone-start-w)]');
  });

  it('keeps a narrow start column at its own width on the phone: a cap, not a floor (#3358)', () => {
    const body = html({ multiColumn: true, stickyStartColumn: 'name', firstSize: 120 });
    expect(body).toContain('--phone-start-w: 120px');
    expect(body).toContain('--phone-table-w: max(100%, 520px)');
  });

  it('moves the start scroll cue to where the pin ends, as the end cue does (#3358)', () => {
    const pinned = html({ multiColumn: true, stickyStartColumn: 'name', firstSize: 400 });
    expect(pinned).toContain('--scroll-cue-start-pin: 180px');
    expect(pinned).toMatch(/data-testid="data-table-scroll-cue-start"[^>]*max-sm:left-\[calc\(1px\+var\(--scroll-cue-start-pin\)\)\]/);
    const plain = html({ multiColumn: true });
    expect(plain).not.toContain('--scroll-cue-start-pin');
    expect(plain).not.toContain('--phone-start-w');
  });
});
