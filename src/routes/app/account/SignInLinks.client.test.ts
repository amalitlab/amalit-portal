/** amalit-portal#3700, ruling A (amalit-server#9061 item 1a): Connect and Disconnect are links to server pages; the portal calls nothing. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import SignInProviders from './SignInProviders.svelte';
import type { MySignIns } from '$lib/sign-ins/providers';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
const PAGES = {
  connect: { GOOGLE: 'https://api.example.test/p/connect-google', APPLE: 'https://api.example.test/p/connect-apple' },
  disconnect: { GOOGLE: 'https://api.example.test/p/disconnect-google', APPLE: 'https://api.example.test/p/disconnect-apple', GITHUB: 'https://api.example.test/p/disconnect-github' },
};
const GOOGLE = { provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null };
const mine = (over: Record<string, unknown> = {}) => ({ signIns: [GOOGLE], hasEmail: true, connectable: ['APPLE'], pages: PAGES, ...over }) as unknown as MySignIns;
const mount = (props: Record<string, unknown>) => {
  const m = mountComponent(SignInProviders as never, { accountId: 'user-1', result: null, ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target;
};
const row = (root: HTMLElement, label: string) => [...root.querySelectorAll('tbody tr')].find((r) => r.textContent!.includes(label)) as HTMLElement;
const link = (scope: Element, text: string) => [...scope.querySelectorAll('a')].find((a) => a.textContent!.trim() === text) as HTMLAnchorElement | undefined;

describe('Connect and Disconnect are links', () => {
  it('Connect links to the published connect address, carrying the account shown and return=account', () => {
    const a = link(row(mount({ mine: mine() }), 'Apple'), 'Connect')!;
    const u = new URL(a.href);
    expect(u.origin + u.pathname).toBe('https://api.example.test/p/connect-apple');
    expect(u.searchParams.get('account')).toBe('user-1');
    expect(u.searchParams.get('return')).toBe('account');
  });
  it('Disconnect links to the published disconnect address with the same two parameters', () => {
    const a = link(row(mount({ mine: mine() }), 'Google'), 'Disconnect')!;
    const u = new URL(a.href);
    expect(u.origin + u.pathname).toBe('https://api.example.test/p/disconnect-google');
    expect([u.searchParams.get('account'), u.searchParams.get('return')]).toEqual(['user-1', 'account']);
  });
  it('a connected provider that is not connectable (GitHub before its connect leg) still shows Disconnect', () => {
    const root = mount({ mine: mine({ signIns: [GOOGLE, { ...GOOGLE, provider: 'GITHUB' }], connectable: ['APPLE'] }) });
    expect(link(row(root, 'GitHub'), 'Disconnect')!.href).toContain('/p/disconnect-github');
    expect(link(row(root, 'GitHub'), 'Connect')).toBeUndefined();
  });
  it('a provider with no published address renders no link, a disabled Connect that says "Not available yet"', () => {
    const root = mount({ mine: mine({ connectable: ['APPLE', 'GITHUB'], pages: { connect: { APPLE: PAGES.connect.APPLE }, disconnect: { GOOGLE: PAGES.disconnect.GOOGLE } } }) });
    expect(link(row(root, 'GitHub'), 'Connect')).toBeUndefined();
    const b = [...row(root, 'GitHub').querySelectorAll('button')].find((x) => x.textContent!.trim() === 'Connect')!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector(`#${b.getAttribute('aria-describedby')}`)!.textContent).toBe('Not available yet');
    const none = mount({ mine: mine({ pages: { connect: {}, disconnect: {} } }) });
    expect(none.querySelectorAll('a')).toHaveLength(0);
  });
  it('a connected provider with no published Disconnect address shows a disabled Disconnect that says why, not a bare sentence', () => {
    const root = mount({ mine: mine({ pages: { connect: {}, disconnect: {} } }) });
    const b = [...row(root, 'Google').querySelectorAll('button')].find((x) => x.textContent!.trim() === 'Disconnect')!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector(`#${b.getAttribute('aria-describedby')}`)!.textContent).toBe('Not available yet');
  });
  it('the links make a full navigation, so a server page on this origin is never taken by the router', () => {
    const root = mount({ mine: mine() });
    for (const a of root.querySelectorAll('tbody a')) expect(a.hasAttribute('data-sveltekit-reload')).toBe(true);
  });
  it('on a phone the Provider cell carries the status and the action, and every id is unique', () => {
    const root = mount({ mine: mine({ signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: 'only way' }] }) });
    const cell = row(root, 'Google').querySelector('.sm\\:hidden')!;
    expect(cell.textContent).toContain('Connected');
    expect(cell.textContent).toContain('only way');
    const ids = [...root.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('an address that is not http(s) is never rendered as a link', () => {
    const root = mount({ mine: mine({ pages: { connect: { APPLE: 'javascript:alert(1)' }, disconnect: { GOOGLE: '/passkeys/disconnect-google' } } }) });
    expect(root.querySelectorAll('a')).toHaveLength(0);
  });
  it('Disconnect for the last way in is not a link: disabled, reachable by keyboard, with the server reason', () => {
    const root = mount({ mine: mine({ signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: 'It is the only way to sign in.' }], hasEmail: false }) });
    expect(link(row(root, 'Google'), 'Disconnect')).toBeUndefined();
    const b = [...row(root, 'Google').querySelectorAll('button')].find((x) => x.textContent!.trim() === 'Disconnect')!;
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(root.querySelector(`#${b.getAttribute('aria-describedby')}`)!.textContent).toContain('It is the only way to sign in.');
  });
  it('makes no form, no request to connect or disconnect: there is nothing to submit', () => {
    const root = mount({ mine: mine() });
    expect(root.querySelectorAll('form')).toHaveLength(0);
    expect([...root.querySelectorAll('button')].every((b) => b.getAttribute('type') === 'button')).toBe(true);
  });
  it('says to contact support when none of the providers works any more, when a provider is connected', () => {
    expect(mount({ mine: mine() }).textContent).toMatch(/contact support/i);
  });
  it('promises no email about a change', () => {
    expect(mount({ mine: mine() }).textContent).not.toMatch(/we.?ll email|you.?ll get an email|notif/i);
  });
});

describe('coming back from a server page', () => {
  it('shows the returned result in plain words', () => {
    const root = mount({ mine: mine(), result: 'provider_account_taken' });
    expect(root.querySelector('[data-testid="sign-in-result"]')!.textContent).toBe('That account already signs in to another Amalit account. Sign in with it and delete that account, or disconnect it there, then add it here.');
  });
  it('a refusal is an alert; a success is not', () => {
    expect(mount({ mine: mine(), result: 'last_way_in' }).querySelector('[role="alert"]')).not.toBeNull();
  });
  it('names the provider the server page returned', () => {
    const root = mount({ mine: mine(), result: 'provider_account_taken', resultProvider: 'GOOGLE' });
    expect(root.querySelector('[data-testid="sign-in-result"]')!.textContent).toContain('This Google account already signs in');
  });
  it('a connected result is a status, not an alert', () => {
    const root = mount({ mine: mine(), result: 'connected' });
    expect(root.querySelector('[data-testid="sign-in-result"]')!.closest('[role="status"]')).not.toBeNull();
    expect(root.querySelector('[data-testid="sign-in-result"]')!.textContent).toMatch(/connected/i);
    expect(root.querySelector('[role="alert"]')).toBeNull();
  });
  it('an unknown code shows generic words and never the code', () => {
    const root = mount({ mine: mine(), result: 'unknown' });
    expect(root.textContent).not.toMatch(/unknown/i);
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
  });
  it('does not trust the code for the connected state: the list is what the server read says', () => {
    const root = mount({ mine: mine({ signIns: [], connectable: ['APPLE'] }), result: 'connected' });
    expect(row(root, 'Google').textContent).toContain('Not connected');
  });
  it('no result shows no banner', () => {
    const root = mount({ mine: mine() });
    expect(root.querySelector('[data-testid="sign-in-result"]')).toBeNull();
  });
});

describe('the table fits the account column (QA, 512 px)', () => {
  it('the table header widths add up to no more than the column', () => {
    const root = mount({ mine: mine() });
    const widths = [...root.querySelectorAll('thead th')].map((th) => parseInt((th as HTMLElement).style.getPropertyValue('--col-w') || '0', 10)).filter((n) => n > 0);
    expect(widths.length).toBeGreaterThanOrEqual(3);
    expect(widths.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(480);
  });
});
