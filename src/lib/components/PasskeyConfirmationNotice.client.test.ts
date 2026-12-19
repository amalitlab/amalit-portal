/**
 * portal#3312 — the notice says the act has NOT happened, links to the server's page, and never shows a key.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import Notice from './PasskeyConfirmationNotice.svelte';
import type { PasskeyAct, PasskeyConfirmation } from '$lib/passkey-confirmation';

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => mounted?.unmount());

async function show(confirmation: PasskeyConfirmation, act: PasskeyAct) {
  mounted = mountComponent(Notice as never, { confirmation, act } as never);
  await tick(2);
  const root = mounted.target;
  return { root, text: root.textContent!.replace(/\s+/g, ' ').trim() };
}

const LINK = 'http://localhost:4000/confirmations/abc123';

describe('pending', () => {
  it.each([
    ['api-key', 'has not been created yet'],
    ['delete-account', 'has not been deleted'],
    ['owner-grant', 'has not been granted yet'],
    ['owner-invite', 'has not been created yet'],
  ] as const)('%s: says it has not happened and links to the confirmation page in a new tab', async (act, phrase) => {
    const { root, text } = await show({ kind: 'pending', ceremonyUrl: LINK }, act);
    expect(text).toContain('Waiting for your passkey');
    expect(text).toContain(phrase);
    const a = root.querySelector<HTMLAnchorElement>('[data-testid="passkey-confirmation-link"]')!;
    expect(a.getAttribute('href')).toBe(LINK);
    expect(a.target).toBe('_blank');
    expect(a.rel).toContain('noopener');
    expect(root.querySelector('[role="status"]')).not.toBeNull();
  });

  it('a waiting request whose link failed the check: pending, no anchor, and not the "sign in as yourself" copy', async () => {
    const { root, text } = await show({ kind: 'pending', ceremonyUrl: null }, 'api-key');
    expect(text).toContain('Waiting for your passkey');
    expect(text).toContain('A confirmation is waiting');
    expect(text).not.toContain('Sign in as yourself');
    expect(root.querySelector('a')).toBeNull();
  });

  it('nothing staged (a worker session, App key, run): says to sign in as yourself, with no anchor, and is not "pending"', async () => {
    const { root, text } = await show({ kind: 'unavailable' }, 'api-key');
    expect(text).toContain('Sign in as yourself');
    expect(text).not.toContain('Waiting for your passkey');
    expect(root.querySelector('a')).toBeNull();
    expect(root.firstElementChild!.getAttribute('role')).toBe('alert');
  });

  it('the two no-link cases read differently', async () => {
    const waiting = (await show({ kind: 'pending', ceremonyUrl: null }, 'api-key')).text;
    mounted!.unmount();
    const none = (await show({ kind: 'unavailable' }, 'api-key')).text;
    expect(waiting).not.toBe(none);
  });
});

describe('registration and limit', () => {
  it('no passkey: says to register one first and links to the server registration page', async () => {
    const { root, text } = await show({ kind: 'registration' }, 'owner-grant');
    expect(text).toContain('Register a passkey first');
    const a = root.querySelector<HTMLAnchorElement>('[data-testid="passkey-confirmation-register"]')!;
    expect(a.getAttribute('href')).toMatch(/\/passkeys\/register$/);
    expect(a.target).toBe('_blank');
  });

  it('cooling-off: says nothing was changed and when to try again, in UTC; with no time it still says so', async () => {
    const withEnd = await show({ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' }, 'api-key');
    expect(withEnd.text).toContain('Your passkey is new');
    expect(withEnd.text).toContain('Nothing was changed. Try again after 2026-12-20 12:00 UTC.');
    expect(withEnd.text).toContain('2026-12-20 12:00 UTC');
    expect(withEnd.root.querySelector('a')).toBeNull();
    mounted!.unmount();
    const noEnd = await show({ kind: 'cooling-off', windowEndsAt: null }, 'api-key');
    expect(noEnd.text).toContain('Your passkey is new');
    expect(noEnd.text).not.toContain('UTC');
  });

  it('limit: says to finish or wait, with no link', async () => {
    const { root, text } = await show({ kind: 'limit' }, 'api-key');
    expect(text).toContain('Too many confirmations waiting');
    expect(root.querySelector('a')).toBeNull();
  });
});
