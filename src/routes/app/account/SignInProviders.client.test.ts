/** amalit-portal#3700: the sign-in providers section on the account page. */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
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
const mine = (over: Partial<MySignIns> = {}): MySignIns => ({ signIns: [GOOGLE], hasEmail: true, connectable: ['APPLE'], ...over } as MySignIns);
const row = (root: HTMLElement, label: string) => [...root.querySelectorAll('tbody tr')].find((r) => r.textContent!.includes(label)) as HTMLElement;
const btn = (scope: Element, text: string) => [...scope.querySelectorAll('button')].find((b) => b.textContent!.trim() === text) as HTMLButtonElement | undefined;

describe('the list', () => {
  it('has one title and a table of the three providers, rendered through DataTable', () => {
    const root = mount({ mine: mine() });
    expect(root.querySelectorAll('h2')).toHaveLength(1);
    expect(root.querySelector('h2')!.textContent).toBe('Sign-in providers');
    expect(root.querySelector('table')).not.toBeNull();
    expect(['Google', 'Apple', 'GitHub'].every((p) => row(root, p))).toBe(true);
  });

  it('marks the connected provider with its date and the others not connected', () => {
    const root = mount({ mine: mine() });
    expect(row(root, 'Google').textContent).toContain('Connected');
    expect(row(root, 'Google').textContent).toContain('Added 2 Nov 2026');
    expect(row(root, 'Apple').textContent).toContain('Not connected');
    expect(row(root, 'GitHub').textContent).toContain('Not connected');
  });

  it('a connected provider with no date says it was added before dates were kept', () => {
    const root = mount({ mine: mine({ signIns: [{ ...GOOGLE, addedAt: null }] as never }) });
    expect(row(root, 'Google').textContent).toContain('Added before dates were kept');
    expect(root.textContent).not.toMatch(new RegExp(`Added ${new Date().getUTCDate()} ${new Date().toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${new Date().getUTCFullYear()}`));
  });

  it('labels are plain verbs, never parenthesised instructions', () => {
    const root = mount({ mine: mine() });
    for (const b of root.querySelectorAll('button')) expect(b.textContent).not.toMatch(/[()]/);
  });

  it('promises no email about a change', () => {
    expect(mount({ mine: mine() }).textContent).not.toMatch(/we.?ll email|you.?ll get an email|notif/i);
  });
});

describe('what the list offers while the actions are held', () => {
  it('GitHub reads "Not available yet" until the server lists it as connectable', () => {
    const r = row(mount({ mine: mine() }), 'GitHub');
    expect(r.textContent).toContain('Not available yet');
    expect([...r.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Connect')!.getAttribute('aria-disabled')).toBe('true');
    const pages = { connect: { GITHUB: 'https://api.example.test/p/connect-github' }, disconnect: {} };
    expect(row(mount({ mine: mine({ connectable: ['APPLE', 'GITHUB'], pages } as never), accountId: 'u1' }), 'GitHub').textContent).not.toContain('Not available yet');
  });
  it('shows no refusal and no save unless one is given', () => {
    expect(mount({ mine: mine() }).querySelector('[role="alert"]')).toBeNull();
  });
});

describe('Disconnect state', () => {
  it('the last way in is disabled, still reachable by keyboard, with the server reason announced', () => {
    const root = mount({ mine: mine({ signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: 'It is the only way to sign in.' }] as never, hasEmail: false }) });
    const b = btn(row(root, 'Google'), 'Disconnect')!;
    expect(b.disabled).toBe(false);
    expect(b.getAttribute('aria-disabled')).toBe('true');
    const why = root.querySelector(`#${b.getAttribute('aria-describedby')}`)!;
    expect(why.textContent).toContain('It is the only way to sign in.');
    b.click();
    flushSync();
    expect(root.querySelector('[role="group"]')).toBeNull();
  });

  it('a blocked Disconnect with no reason from the server still reads as blocked, without an invented reason', () => {
    const root = mount({ mine: mine({ signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: null }] as never }) });
    const b = btn(row(root, 'Google'), 'Disconnect')!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    btn(row(root, 'Google'), 'Disconnect')!.click();
    flushSync();
    expect(root.querySelector('[role="group"]')).toBeNull();
  });

});
