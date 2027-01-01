/**
 * portal#3826 — a task page's sections come in one fixed order on every task:
 * Details, Properties, Sub tasks, Blockers, Clones, History (Holger, 2027-01-01).
 * Read from the page source: each section is a lazy or conditional block, so the order the template writes them in is
 * the order a reader gets them.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
const at = (needle: string) => {
  const i = source.indexOf(needle);
  expect(i, needle).toBeGreaterThan(-1);
  expect(source.indexOf(needle, i + 1), `${needle} appears once`).toBe(-1);
  return i;
};

describe('task page section order (portal#3826)', () => {
  it('Details, Properties, Sub tasks, Blockers, Clones, History', () => {
    const order = [
      at('aria-labelledby="task-facts"'),
      at('<TaskProperties '),
      at('aria-labelledby="subtasks-heading"'),
      at('section="dependencies"'),
      at('section="clones"'),
      at('aria-labelledby="history-heading"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
