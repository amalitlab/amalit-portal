import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import BlockerList from './BlockerList.svelte';
import type { MetricsBlockers, MetricsTaskRef } from '$lib/team-metrics/types';

// amalit-portal#3321: the entries of a blocker list exist only once it is opened (up to 200 pairs a project, ten projects a page).
const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const ref = (id: string, handle: string, name: string | null, assignee: string | null, urn: string | null = null): MetricsTaskRef => ({
  id, handle, name, assignee: assignee ? { id: `u-${id}-long`, kind: urn ? 'WORKER' : 'USER', name: assignee, urn } : null,
});
const open = async (blockers: MetricsBlockers) => {
  const m = mountComponent(BlockerList as never, { blockers, appId: 'app1' } as never) as unknown as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m;
};
// jsdom does not fire `toggle` from a summary click, so open the element and send the event the browser sends.
const reveal = async (m: Mounted<Record<string, unknown>>) => {
  const d = m.target.querySelector('details') as HTMLDetailsElement;
  d.open = true;
  d.dispatchEvent(new Event('toggle'));
  await tick(2);
};
const entries = [{ blocked: ref('tb1', 'AT0.5', 'Ship it', 'Ana'), blocker: ref('tk1', 'AT0.9', 'Fix CI', 'Bo', 'hrn:worker:hadronmemory.com:hadron-dev-team:bo') }];

describe('blocker entries', () => {
  it('are not built until the list is opened', async () => {
    const m = await open({ total: 1, truncated: false, entries });
    expect(m.target.querySelectorAll('[data-testid="metrics-blocker-entry"]').length).toBe(0);
    expect(m.target.textContent).toContain('1 blocker');
    await reveal(m);
    expect(m.target.querySelectorAll('[data-testid="metrics-blocker-entry"]').length).toBe(1);
  });

  it('each task links to its task page, with its assignee', async () => {
    const m = await open({ total: 1, truncated: false, entries });
    await reveal(m);
    const hrefs = [...m.target.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/app/apps/app1/tasks/tb1');
    expect(hrefs).toContain('/app/apps/app1/tasks/tk1');
    const text = m.target.textContent ?? '';
    for (const w of ['Ship it', 'Fix CI', 'Ana', 'Bo']) expect(text).toContain(w);
  });

  it('an unreadable name shows the handle once, still linked, and no assignee says unassigned', async () => {
    const m = await open({ total: 1, truncated: false, entries: [{ blocked: ref('tb2', 'AT0.6', null, null), blocker: ref('tk2', 'AT0.10', 'Named', 'Bo') }] });
    await reveal(m);
    const link = m.target.querySelector('a[href="/app/apps/app1/tasks/tb2"]')!;
    expect(link.textContent).toBe('AT0.6');
    expect((m.target.textContent ?? '').match(/AT0\.6/g)?.length).toBe(1);
    expect(m.target.textContent).toContain('unassigned');
  });

  it('a cut list says N of the exact total and still lists only what it has', async () => {
    const m = await open({ total: 450, truncated: true, entries });
    expect(m.target.textContent).toContain('1 of 450 blockers');
    expect(m.target.textContent).toContain('cut short');
  });
});

// amalit-portal#3691: an opened entry sits in the 420px Blockers column, so it stacks and wraps instead of spreading over three columns.
describe('an opened blocker entry fits its column (#3691)', () => {
  const longName = 'A very long task title with an-unbroken-token-that-would-push-the-column-wider-than-it-is-'.repeat(3);
  const longUrn = 'hrn:worker:hadronmemory.com:hadron-dev-team:a-worker-with-a-very-long-name-indeed';
  const wide = [
    { blocked: ref('tb1', 'AT0.5', longName, 'Ana'), blocker: ref('tk1', 'AT0.9', 'Fix CI', 'Bo', longUrn) },
    { blocked: ref('tb1', 'AT0.5', longName, 'Ana'), blocker: ref('tk2', 'AT0.11', 'Second blocker', 'Cy') },
  ];

  it('stacks the blocked task over its blocker: no three-column grid, no sideways arrow', async () => {
    const m = await open({ total: 2, truncated: false, entries: wide });
    await reveal(m);
    const entry = m.target.querySelector('[data-testid="metrics-blocker-entry"]') as HTMLElement;
    expect(entry.className).not.toMatch(/grid-cols/);
    expect(entry.className).not.toMatch(/\bsm:/);
    expect(entry.textContent).not.toContain('←');
    const text = entry.textContent ?? '';
    expect(text.indexOf('Blocked')).toBeLessThan(text.indexOf('Blocked by'));
  });

  it('lets a long title wrap inside the column', async () => {
    const m = await open({ total: 2, truncated: false, entries: wide });
    await reveal(m);
    const link = m.target.querySelector('a[href="/app/apps/app1/tasks/tb1"]') as HTMLElement;
    expect(link.className).toMatch(/break-words|overflow-wrap:anywhere/);
    expect(link.closest('li')!.className).toMatch(/min-w-0/);
  });

  it('still lists one entry per (blocked task, blocker) pair, and the cut-short flag stays', async () => {
    const m = await open({ total: 450, truncated: true, entries: wide });
    expect(m.target.textContent).toContain('2 of 450 blockers');
    await reveal(m);
    expect(m.target.querySelectorAll('[data-testid="metrics-blocker-entry"]').length).toBe(2);
  });
});

