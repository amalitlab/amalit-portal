/** amalit-portal#3833: a pending removal beside its provider on the sign-in settings page, and a failed read said plainly. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import SignInProviders from './SignInProviders.svelte';
import type { MySignIns } from '$lib/sign-ins/providers';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetNavigationCalls(); });
const mount = (props: Record<string, unknown>) => {
  const m = mountComponent(SignInProviders as never, { ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target;
};
const GOOGLE = { provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null };
const mine = { signIns: [GOOGLE], hasEmail: true, connectable: ['APPLE'] } as unknown as MySignIns;
const OPEN = { kind: 'ok' as const, open: [{ id: 'req-1', provider: 'GOOGLE', effectiveAt: '2027-01-09T09:00:00Z' }] };

describe('pending removals on the settings page (#3833)', () => {
  it('lists the removal beside the provider, not before its date, with the stop', async () => {
    const root = mount({ mine, accountId: 'u1', removals: OPEN });
    await tick(2);
    const pending = root.querySelector('[data-testid="sign-in-removal-pending"]')!;
    expect(pending.textContent).toMatch(/Removal requested, not before Jan (8|9), 2027/);
    expect(root.querySelector('form[action="/app/account?/stopSignInRemoval"]')).not.toBeNull();
  });

  it('shows nothing extra when nothing is pending, when none was read, or for another provider', async () => {
    for (const removals of [{ kind: 'ok', open: [] }, null, undefined, { kind: 'ok', open: [{ id: 'r', provider: 'APPLE', effectiveAt: '2027-01-09T09:00:00Z' }] }]) {
      const root = mount({ mine, accountId: 'u1', removals });
      await tick(2);
      expect(root.querySelector('[data-testid="sign-in-removal-pending"]'), JSON.stringify(removals)).toBeNull();
      expect(root.querySelector('form[action="/app/account?/stopSignInRemoval"]')).toBeNull();
    }
  });

  it('a failed read says plainly it could not load, and is not an empty list', async () => {
    const root = mount({ mine, accountId: 'u1', removals: { kind: 'failed' } });
    await tick(2);
    expect(root.querySelector('[data-testid="sign-in-removals-load-failed"]')!.textContent).toBe('Could not load pending sign-in removals.');
    expect(root.querySelector('[data-testid="sign-in-removal-pending"]')).toBeNull();
  });
});
