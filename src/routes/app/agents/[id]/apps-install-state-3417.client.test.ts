/** portal#3417: the Apps tab has a Status column that says what the server answered for each install, and nothing finer. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const acme = { id: 'o-acme', name: 'Acme', urn: 'hrn:org:acme.com' };
const row = (n: number, install: unknown) => ({ id: `app-${n}`, name: `App ${n}`, urn: `hrn:app:x:app-${n}`, orgId: acme.id, install });

async function mountApps(installedApps: unknown[]) {
  const data = await pageData('a', { mentionOnly: false });
  const props = reactiveProps<Record<string, unknown>>({ data: { ...data, navOrgs: [acme], installedApps }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Apps'))?.click();
  flushSync();
  return m;
}

/** The text of the Status cell of each body row. */
function statusCells(root: HTMLElement): string[] {
  const heads = [...root.querySelectorAll('thead th')].map((h) => h.textContent?.trim() ?? '');
  const at = heads.findIndex((h) => h.startsWith('Status'));
  expect(at, `a Status column among ${heads.join('|')}`).toBeGreaterThanOrEqual(0);
  return [...root.querySelectorAll('tbody tr')].map((r) => (r.querySelectorAll('td')[at]?.textContent ?? '').replace(/\s+/g, ' ').trim());
}

describe('Apps tab Status column (portal#3417)', () => {
  it('says nothing extra for a usable row', async () => {
    const m = await mountApps([row(1, { kind: 'usable' })]);
    expect(statusCells(m.target)).toEqual(['']);
  });

  it.each([
    ['APP_UNINSTALLED', /app is uninstalled/i],
    ['LICENSE_UNAVAILABLE', /no valid licence for this agent.*admin of the app.s organization.*owner of a personal app.*can see why/i],
    ['LICENSE_MISSING', /no licence for this agent/i],
    ['LICENSE_EXPIRED', /licence has expired/i],
    ['LICENSE_NOT_YET_ACTIVE', /licence is not active yet/i],
  ])('says why an unusable row is unusable: %s', async (reason, text) => {
    const m = await mountApps([row(1, { kind: 'unusable', reason })]);
    const [cell] = statusCells(m.target);
    expect(cell).toMatch(/not usable/i);
    expect(cell).toMatch(text);
    expect(cell).not.toContain(reason);
  });

  it('says a revoked licence was revoked, and never by whom', async () => {
    const m = await mountApps([row(1, { kind: 'unusable', reason: 'LICENSE_REVOKED' })]);
    const [cell] = statusCells(m.target);
    expect(cell).toMatch(/licence was revoked/i);
    expect(cell).not.toMatch(/revoked by|by the (organi[sz]ation|owner|admin)/i);
  });

  it('names both causes of OWNER_NOT_ELIGIBLE', async () => {
    const m = await mountApps([row(1, { kind: 'unusable', reason: 'OWNER_NOT_ELIGIBLE' })]);
    const [cell] = statusCells(m.target);
    expect(cell).toMatch(/owner is not a current member of the agent.s organization/i);
    expect(cell).toMatch(/\bor\b.*agent is not shared with that organization/i);
  });

  it('says only "not usable" for a reason this build does not know', async () => {
    const m = await mountApps([row(1, { kind: 'unusable', reason: null })]);
    expect(statusCells(m.target)[0]).toMatch(/^not usable\.?$/i);
  });

  it('says a hidden state is not shown to you, as neither usable nor unusable, and invents no reason', async () => {
    const m = await mountApps([row(1, { kind: 'hidden' })]);
    const [cell] = statusCells(m.target);
    expect(cell).toMatch(/not shown to you/i);
    expect(cell).not.toMatch(/not usable|licen[cs]e/i);
  });

  it('says an unchecked state could not be checked, and never reads as usable', async () => {
    const m = await mountApps([row(1, { kind: 'unchecked' })]);
    const [cell] = statusCells(m.target);
    expect(cell).toMatch(/could not be checked/i);
    expect(cell).not.toBe('');
  });

  it('reads a row with no install field at all as could not be checked', async () => {
    const m = await mountApps([{ id: 'app-1', name: 'App 1', urn: 'hrn:app:x:app-1', orgId: acme.id }]);
    expect(statusCells(m.target)[0]).toMatch(/could not be checked/i);
  });

  it('says each row its own thing', async () => {
    const m = await mountApps([row(1, { kind: 'usable' }), row(2, { kind: 'unusable', reason: 'LICENSE_MISSING' }), row(3, { kind: 'hidden' })]);
    const cells = statusCells(m.target);
    expect(cells[0]).toBe('');
    expect(cells[1]).toMatch(/no licence/i);
    expect(cells[2]).toMatch(/not shown/i);
  });
});
