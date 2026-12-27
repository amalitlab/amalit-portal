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
