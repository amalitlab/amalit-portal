// portal#3661: turning the column on shows when the secret was deleted, and the dash for a grant it did not end.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const grant = (id: string, over: Record<string, unknown>) => ({
  id, appId: 'app-1', action: 'node.read', holderKind: 'USER', holderId: 'u1', values: null, reason: 'because',
  startsAt: null, expiresAt: null, maxUses: null, useCount: 0, createdAt: '2026-01-01T00:00:00Z',
  activatedAt: null, revokedAt: null, secretDeletedAt: null, allows: false, app: null, appStatus: 'unopenable', ...over,
});
let m: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const heads = (t: HTMLElement) => [...t.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '');

describe('Secret deleted column (#3661)', () => {
  it('is hidden at first and the column toggle turns it on', () => {
    m = mountComponent(Page as never, { data: { unavailable: false, grants: [grant('g1', { secretDeletedAt: '2026-12-25T10:00:00Z' }), grant('g2', {})] } } as never);
    flushSync();
    expect(heads(m.target).some((h) => h.startsWith('Secret deleted'))).toBe(false);
    // The Columns dropdown renders its labels only while open; jsdom never fires the `toggle` event itself.
    const details = m.target.querySelector('details')!;
    details.querySelector('summary')!.click();
    details.dispatchEvent(new Event('toggle'));
    flushSync();
    const toggle = [...m.target.querySelectorAll('input[type="checkbox"]')].find((i) => i.closest('label')?.textContent?.includes('Secret deleted')) as HTMLInputElement | undefined;
    expect(toggle, 'a toggle for the column').toBeDefined();
    toggle!.click();
    flushSync();
    const i = heads(m.target).findIndex((h) => h.startsWith('Secret deleted'));
    expect(i).toBeGreaterThanOrEqual(0);
    const rows = [...m.target.querySelectorAll('tbody tr')];
    expect(rows[0].querySelectorAll('td')[i].textContent).toContain('2026');
    expect(rows[1].querySelectorAll('td')[i].textContent?.trim()).toBe('—');
  });
});
