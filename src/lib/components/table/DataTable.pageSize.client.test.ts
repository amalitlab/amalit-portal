/**
 * portal#3718: the footer's rows-per-page select showed an empty box on any table whose page size is not one of its fixed options.
 * The bulk boot prompts page opens at 25 rows; so do 22 other tables (and 5, 40, 200...). A `<select>` whose value matches no option
 * displays nothing, in light and dark alike, so the fix is that the select always offers the size the table is on, and the colours
 * that make the shown text readable are pinned here as well.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import TableFooterHarness from '$lib/test/TableFooterHarness.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

function footerSelect(pageSize?: number): HTMLSelectElement {
  const m = mountComponent(TableFooterHarness as never, (pageSize === undefined ? {} : { pageSize }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target.querySelector('[data-testid="table-footer"] select') as HTMLSelectElement;
}
const shown = (s: HTMLSelectElement) => s.selectedOptions[0]?.textContent?.trim() ?? '';
const sizes = (s: HTMLSelectElement) => [...s.options].map((o) => Number(o.value));

describe('rows-per-page select (portal#3718)', () => {
  it.each([5, 25, 40, 200])('on a table at %i rows the select shows that size, not an empty box', (size) => {
    const s = footerSelect(size);
    expect(s.value).toBe(String(size));
    expect(shown(s)).toBe(`${size} per page`);
    expect(sizes(s)).toContain(size);
  });

  it('keeps the usual sizes in ascending order, with the odd one in its place', () => {
    expect(sizes(footerSelect(25))).toEqual([10, 20, 25, 50, 100]);
    expect(sizes(footerSelect(200))).toEqual([10, 20, 50, 100, 200]);
    expect(sizes(footerSelect(5))).toEqual([5, 10, 20, 50, 100]);
  });

  it('a table on a usual size gets no extra option', () => {
    for (const size of [10, 20, 50, 100]) expect(sizes(footerSelect(size))).toEqual([10, 20, 50, 100]);
  });

  it('picking another size still works, and the select then shows it', () => {
    const s = footerSelect(25);
    s.value = '50';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(s.value).toBe('50');
    expect(shown(s)).toBe('50 per page');
  });

  it('the size the table opened at stays offered after another is picked, so the person can go back', () => {
    const s = footerSelect(25);
    s.value = '50';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(sizes(s)).toEqual([10, 20, 25, 50, 100]);
    s.value = '25';
    s.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(s.value).toBe('25');
    expect(shown(s)).toBe('25 per page');
  });

  it.each([0, -5, Number.NaN, Number.POSITIVE_INFINITY])('a size of %s is never offered as an option', (size) => {
    expect(sizes(footerSelect(size))).toEqual([10, 20, 50, 100]);
  });

  it('pins a readable colour pair in each mode: dark text on a light fill, light text on a dark fill', () => {
    const cls = footerSelect(25).className;
    expect(cls).toMatch(/(^|\s)text-zinc-900(\s|$)/);
    expect(cls).toMatch(/(^|\s)!bg-zinc-100(\s|$)/);
    expect(cls).toMatch(/(^|\s)dark:text-white(\s|$)/);
    expect(cls).toMatch(/(^|\s)dark:!bg-zinc-800(\s|$)/);
  });
});
