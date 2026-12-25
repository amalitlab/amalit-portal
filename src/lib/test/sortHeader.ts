import { flushSync } from 'svelte';

/** The `<th>` whose label is exactly `label`. */
export function header(root: HTMLElement, label: string): HTMLElement {
  const th = [...root.querySelectorAll<HTMLElement>('th')].find((h) => h.textContent?.trim().replace(/[▲▼⇅]/g, '').trim() === label);
  if (!th) throw new Error(`no column header "${label}"`);
  return th;
}
/** A header click, as a reader makes it (portal#3633: the mounted sort tests of the six server-sorted grids). */
export function clickHeader(root: HTMLElement, label: string): void {
  header(root, label).click();
  flushSync();
}
/** The text of the first cell of each body row, in the order shown. */
export const firstColumn = (root: HTMLElement): string[] => [...root.querySelectorAll('tbody tr')].map((r) => r.querySelector('td')?.textContent?.trim() ?? '');
