// portal#3552: My grants shows a described grant's words as text, and the uses left.
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const HOSTILE = '<img src=x onerror="alert(1)"> "double" \'single\' back\\slash\nsecond line <b>bold</b>';
const grant = (over: Record<string, unknown>) => ({
  id: 'g1', appId: 'app-1', action: 'schedule.create', holderKind: 'USER', holderId: 'u1', values: { entryNode: 'n1' },
  reason: 'because', startsAt: null, expiresAt: '2027-03-01T00:00:00Z', maxUses: null, useCount: 0,
  createdAt: '2026-01-01T00:00:00Z', activatedAt: null, revokedAt: null, allows: false, app: null, appStatus: 'unopenable', ...over,
});
let m: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const mount = (over: Record<string, unknown>) => {
  m = mountComponent(Page as never, { data: { unavailable: false, grants: [grant(over)] } } as never) as never;
  return m!.target;
};
const cell = (t: HTMLElement, header: string) => {
  const i = [...t.querySelectorAll('thead th')].findIndex((th) => th.textContent?.trim().startsWith(header));
  expect(i, header).toBeGreaterThanOrEqual(0);
  return t.querySelectorAll('tbody tr:first-child td')[i] as HTMLElement;
};

describe('a described grant on My grants', () => {
  it('shows its words as text and says it is described', () => {
    const t = mount({ action: 'act.described', values: { act: HOSTILE }, maxUses: 3 });
    const c = cell(t, 'Values');
    expect(c.querySelector('[data-testid="described-words"]')!.textContent).toBe(HOSTILE);
    expect(c.querySelector('img, b')).toBeNull();
    expect(c.textContent).toContain('Described in words');
    expect(cell(t, 'Expires').textContent).toContain('2027');
  });

  it('shows the uses left when the grant has a use limit, and only the count when it has none', () => {
    expect(cell(mount({ action: 'act.described', values: { act: 'x' }, maxUses: 5, useCount: 2 }), 'Uses').textContent).toMatch(/2.*3 left/);
    m!.unmount();
    expect(cell(mount({ maxUses: null, useCount: 2 }), 'Uses').textContent?.trim()).toBe('2');
  });
});

describe('a node-ref grant on My grants is unchanged', () => {
  it('shows key: value text and no described wording', () => {
    const t = mount({});
    expect(cell(t, 'Values').textContent?.trim()).toBe('entryNode: n1');
    expect(t.querySelector('[data-testid="described-words"]')).toBeNull();
  });
});
