/** portal#3491: the Installation row says usable installs, says the list can differ either way, and shows only to the audience the server gives the real number. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const app = (n: number) => ({ id: `app-${n}`, name: `App ${n}`, urn: `hrn:app:x:app-${n}`, orgId: null });
const ORG = { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com', members: [] };

async function mountPage(agentOverride: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const data = await pageData('a', { mentionOnly: false }, agentOverride);
  const props = reactiveProps<Record<string, unknown>>({ data: { ...data, ...extra }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  return m;
}

const row = (root: HTMLElement) =>
  [...root.querySelectorAll('div')].find((d) => d.querySelector(':scope > span')?.textContent?.trim() === 'Usable in');

// A hidden row must be absent under EITHER label: matching only the new one would pass on a page that still shows "Installed in 0 Apps".
const anyCountRow = (root: HTMLElement) =>
  [...root.querySelectorAll('div > span')].find((s) => ['Usable in', 'Installed in'].includes(s.textContent?.trim() ?? ''));

describe('portal#3491 agent Installation row', () => {
  it('labels the number as usable installs, with a count of 0, 1 and many', async () => {
    for (const [n, text] of [[0, '0 Apps'], [1, '1 App'], [7, '7 Apps']] as const) {
      const m = await mountPage({ ownerUserId: 'user-1', appCount: n });
      expect(row(m.target)?.textContent?.replace(/\s+/g, ' ')).toContain(text);
      expect(m.target.textContent).not.toContain('Installed in');
    }
  });

  it('says the number can differ from the Apps list when appCount is SMALLER than the list', async () => {
    const m = await mountPage({ ownerUserId: 'user-1', appCount: 2 }, { installedApps: [app(1), app(2), app(3)] });
    expect(row(m.target)?.textContent).toContain('2 Apps');
    expect(m.target.textContent).toContain('including Apps you cannot open');
    expect(m.target.textContent).toContain('can differ from the list');
  });

  it('says the same when appCount is LARGER than the list', async () => {
    const m = await mountPage({ ownerUserId: 'user-1', appCount: 5 }, { installedApps: [app(1), app(2)] });
    expect(row(m.target)?.textContent).toContain('5 Apps');
    expect(m.target.textContent).toContain('including Apps you cannot open');
    expect(m.target.textContent).toContain('can differ from the list');
  });

  it("shows an organization's Agent to a viewer whose org loaded", async () => {
    const m = await mountPage({ organizationId: 'org-1', visibility: 'ORG', appCount: 3 }, { org: ORG });
    expect(row(m.target)).toBeTruthy();
  });

  it('hides it when the org did not load, never reading 0 Apps', async () => {
    const m = await mountPage({ organizationId: 'org-1', visibility: 'PUBLIC', appCount: 0 }, { org: null });
    expect(anyCountRow(m.target)).toBeUndefined();
    expect(m.target.textContent).not.toContain('0 Apps');
  });

  it('shows a personal Agent to its owner', async () => {
    const m = await mountPage({ ownerUserId: 'user-1', appCount: 4 });
    expect(row(m.target)).toBeTruthy();
  });

  it('hides a PUBLIC personal Agent from a non-owner', async () => {
    const m = await mountPage({ ownerUserId: 'someone-else', visibility: 'PUBLIC', appCount: 0 });
    expect(anyCountRow(m.target)).toBeUndefined();
  });

  it('hides a personal Agent while impersonating', async () => {
    const m = await mountPage({ ownerUserId: 'user-1', appCount: 0 }, { impersonating: 'Ada (ada@example.com)' });
    expect(anyCountRow(m.target)).toBeUndefined();
  });
});
