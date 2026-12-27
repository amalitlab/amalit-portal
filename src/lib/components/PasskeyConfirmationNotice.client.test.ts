/**
 * portal#3312 — the notice says the act has NOT happened, links to the server's page, and never shows a key.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick } from '$lib/test/mountComponent';
import Notice from './PasskeyConfirmationNotice.svelte';
import { PASSKEY_UNAVAILABLE_REASONS, type PasskeyAct, type PasskeyConfirmation } from '$lib/passkey-confirmation';
import { passkeyConfirmationStrings as s } from '$lib/i18n/passkey-confirmation-strings';

const ACTS = ['api-key', 'delete-account', 'delete-other-account', 'owner-grant', 'owner-invite'] as const satisfies readonly PasskeyAct[];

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
  it.each(ACTS)('%s: says it has not happened and links to the confirmation page in a new tab', async (act) => {
    const { root, text } = await show({ kind: 'pending', ceremonyUrl: LINK }, act);
    expect(text).toContain(s.pendingHeading());
    expect(text).toContain(s.pending(act));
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
    expect(text).not.toContain(s.unavailable(null));
    expect(root.querySelector('a')).toBeNull();
  });

  it('REQUIRED with no request: a plain refusal that says nothing was changed, with no anchor and no button, and not the UNAVAILABLE copy', async () => {
    const { root, text } = await show({ kind: 'no-request' }, 'api-key');
    expect(text).toContain(s.noRequest());
    expect(text).not.toContain(s.pendingHeading());
    expect(text).not.toContain(s.unavailable(null));
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.firstElementChild!.getAttribute('role')).toBe('alert');
  });

  it('the no-request copy says nothing was changed, allows one more try, and says where to go if it repeats', () => {
    expect(s.noRequest()).toBe('The server asked for a passkey confirmation but gave none to open here, so nothing was changed. Try once more; if it happens again, contact support.');
  });

  it.each([
    ['a waiting request with no link', { kind: 'pending', ceremonyUrl: null }],
    ['no request', { kind: 'no-request' }],
    ['an unavailable caller', { kind: 'unavailable', reason: 'RUN' }],
  ] as const)('%s reads differently from the other no-link cases', async (_name, confirmation) => {
    const texts = new Map<string, string>();
    texts.set('pending', s.pendingNoLink());
    texts.set('no-request', s.noRequest());
    texts.set('unavailable', s.unavailable('RUN'));
    const { text } = await show(confirmation as PasskeyConfirmation, 'api-key');
    const mine = texts.get(confirmation.kind === 'pending' ? 'pending' : confirmation.kind)!;
    expect(text).toContain(mine);
    for (const [kind, other] of texts) if (kind !== (confirmation.kind === 'pending' ? 'pending' : confirmation.kind)) expect(text).not.toContain(other);
  });
});

// portal#3503: a caller that can never confirm is told so and is never offered a ceremony: no anchor, no button, and none
// of the copy that says a confirmation is waiting. The words are read from the strings module, not retyped here (portal#3553).
describe('unavailable (portal#3503)', () => {
  const cases = PASSKEY_UNAVAILABLE_REASONS.flatMap((reason) => ACTS.map((act) => [reason, act] as const));
  it.each(cases)('%s, %s: refuses, says what to do, and offers no ceremony', async (reason, act) => {
    const { root, text } = await show({ kind: 'unavailable', reason }, act);
    expect(text).toContain(s.unavailableHeading());
    expect(text).toContain(s.unavailable(reason));
    expect(text).not.toContain(s.pendingHeading());
    expect(text).not.toContain(s.open());
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.querySelector('[data-testid="passkey-confirmation-link"]')).toBeNull();
    expect(root.firstElementChild!.getAttribute('role')).toBe('alert');
    expect(root.firstElementChild!.getAttribute('data-kind')).toBe('unavailable');
  });

  it.each(PASSKEY_UNAVAILABLE_REASONS)('%s: the notice body is exactly the strings module\'s body for it, heading first', async (reason) => {
    const { text } = await show({ kind: 'unavailable', reason }, 'api-key');
    expect(text).toBe(`${s.unavailableHeading()} ${s.unavailable(reason)}`);
  });

  // The one place the words are pinned as written (portal#3553, UX seat): the reason comes first, and an automated run or a
  // worker session is not told to sign in, since it cannot. Everything else above reads its words from the strings module.
  it('RUN and WORKER_SESSION say who has to do the act and do not tell them to sign in; the others keep the general body', () => {
    expect(s.unavailable('RUN')).toBe('An automated run cannot confirm with a passkey, and nothing was changed. A person has to do this.');
    expect(s.unavailable('WORKER_SESSION')).toBe('A worker session cannot confirm with a passkey, and nothing was changed. Ask the person who holds it to do this.');
    for (const reason of ['IMPERSONATION', 'APP_KEY', null] as const) {
      expect(s.unavailable(reason)).toBe('This session cannot confirm with a passkey, and nothing was changed. Sign in as yourself and try again.');
    }
  });

  it('an unknown or missing reason: the same general refusal, still no ceremony', async () => {
    const { root, text } = await show({ kind: 'unavailable', reason: null }, 'owner-grant');
    expect(text).toBe(`${s.unavailableHeading()} ${s.unavailable(null)}`);
    expect(text).not.toContain('undefined');
    expect(text).not.toContain('null');
    expect(root.querySelector('a')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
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
    expect(a.getAttribute('href')).toMatch(/\/passkeys\/register\?return=action$/);
    expect(a.target).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(a.textContent).toContain('opens on the server in a new tab');
  });

  it('cooling-off with an end: says nothing was changed and when to try again, in UTC', async () => {
    const withEnd = await show({ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' }, 'api-key');
    expect(withEnd.text).toContain('Your passkey is new');
    expect(withEnd.text).toContain('Nothing was changed. Try again after 2026-12-20 12:00 UTC.');
    expect(withEnd.text).toContain('2026-12-20 12:00 UTC');
    expect(withEnd.root.querySelector('a')).toBeNull();
  });

  it('cooling-off with no end: still says the passkey is new, and shows no time', async () => {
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
