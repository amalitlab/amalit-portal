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

  it('REQUIRED with no request: a plain refusal that says nothing was changed, with no anchor and no button, and not the UNAVAILABLE copy', async () => {
    const { root, text } = await show({ kind: 'no-request' }, 'api-key');
    expect(text).toContain('nothing was changed');
    expect(text).not.toContain('Waiting for your passkey');
    expect(text).not.toContain('Sign in as yourself');
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.firstElementChild!.getAttribute('role')).toBe('alert');
  });

  it('the no-link cases read differently from each other', async () => {
    const waiting = (await show({ kind: 'pending', ceremonyUrl: null }, 'api-key')).text;
    mounted!.unmount();
    const none = (await show({ kind: 'no-request' }, 'api-key')).text;
    mounted!.unmount();
    const never = (await show({ kind: 'unavailable', reason: 'RUN' }, 'api-key')).text;
    expect(new Set([waiting, none, never]).size).toBe(3);
  });
});

// portal#3503: a caller that can never confirm is told so, in words for the reason given, and is never offered a
// ceremony: no anchor, no button, and none of the copy that says a confirmation is waiting.
describe('unavailable (portal#3503)', () => {
  it.each([
    ['IMPERSONATION', 'impersonating someone'],
    ['RUN', 'automated run'],
    ['WORKER_SESSION', 'worker session'],
    ['APP_KEY', 'App key'],
  ] as const)('%s: names the reason in plain words and offers no ceremony', async (reason, words) => {
    for (const [i, act] of (['api-key', 'delete-account', 'owner-grant', 'owner-invite'] as const).entries()) {
      if (i > 0) mounted!.unmount();
      const { root, text } = await show({ kind: 'unavailable', reason }, act);
      expect(text).toContain('Needs you, signed in as yourself');
      expect(text).toContain('cannot confirm');
      expect(text).toContain(words);
      expect(text).toContain('nothing was changed');
      expect(text).not.toContain('Waiting for your passkey');
      expect(text).not.toContain('Open the confirmation page');
      expect(root.querySelector('a')).toBeNull();
      expect(root.querySelector('button')).toBeNull();
      expect(root.querySelector('[data-testid="passkey-confirmation-link"]')).toBeNull();
      expect(root.firstElementChild!.getAttribute('role')).toBe('alert');
      expect(root.firstElementChild!.getAttribute('data-kind')).toBe('unavailable');
    }
  });

  it('names the reason given without saying it is the only one that applies', async () => {
    const { text } = await show({ kind: 'unavailable', reason: 'RUN' }, 'api-key');
    expect(text).toContain('Reason given:');
    expect(text).not.toMatch(/\bonly\b/i);
  });

  it('an unknown or missing reason: the same refusal in general words, still no ceremony', async () => {
    const { root, text } = await show({ kind: 'unavailable', reason: null }, 'owner-grant');
    expect(text).toContain('Needs you, signed in as yourself');
    expect(text).toContain('cannot confirm');
    expect(text).not.toContain('Reason given');
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
  });

  it('each reason reads differently', async () => {
    const texts: string[] = [];
    for (const [i, reason] of (['IMPERSONATION', 'RUN', 'WORKER_SESSION', 'APP_KEY'] as const).entries()) {
      if (i > 0) mounted!.unmount();
      texts.push((await show({ kind: 'unavailable', reason }, 'api-key')).text);
    }
    expect(new Set(texts).size).toBe(4);
  });

  it('a person acting as themselves still gets the ceremony link', async () => {
    const { root } = await show({ kind: 'pending', ceremonyUrl: LINK }, 'owner-grant');
    expect(root.querySelector('[data-testid="passkey-confirmation-link"]')!.getAttribute('href')).toBe(LINK);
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
