/**
 * portal#3312 — account deletion the server asked a passkey for is shown as pending: the page does not read as
 * deleted, offers no second submit, and links to the server's confirmation page.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const user = { id: 'u1', name: 'Ada', handle: 'ada', email: 'ada@example.com', githubUsername: null, avatarUrl: null };
const profileForm = { id: 'f1', valid: true, posted: false, errors: {}, constraints: {}, data: { name: 'Ada', handle: 'ada', email: 'ada@example.com' } };

function mountWith(form: Record<string, unknown> | null) {
  const m = mountComponent(Page as never, { data: { user, form: profileForm, passkeysUrl: Promise.resolve(null) }, form } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}

describe('portal#3312 account deletion', () => {
  it('pending: the notice with the link, no delete form, no error', () => {
    const root = mountWith({ deleteConfirmation: { kind: 'pending', ceremonyUrl: 'http://localhost:4000/confirmations/r1' } });
    const notice = root.querySelector('[data-testid="delete-account-confirmation"]')!;
    expect(notice.textContent).toContain('has not been deleted');
    expect(notice.querySelector('a')!.getAttribute('href')).toBe('http://localhost:4000/confirmations/r1');
    expect(root.querySelector('form[action="?/deleteAccount"]')).toBeNull();
    expect(root.textContent).not.toContain('Type DELETE');
  });

  it('no passkey: says to register first and keeps the delete control', () => {
    const root = mountWith({ deleteConfirmation: { kind: 'registration' } });
    expect(root.querySelector('[data-testid="delete-account-confirmation"]')!.textContent).toContain('Register a passkey first');
    expect(root.querySelector('form[action="?/deleteAccount"]')).not.toBeNull();
  });

  it.each([
    [{ kind: 'unavailable' }, 'Sign in as yourself'],
    [{ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' }, '2026-12-20 12:00 UTC'],
    [{ kind: 'limit' }, 'Too many confirmations waiting'],
  ])('%j: shows the notice and keeps the delete control', (deleteConfirmation, phrase) => {
    const root = mountWith({ deleteConfirmation });
    expect(root.querySelector('[data-testid="delete-account-confirmation"]')!.textContent).toContain(phrase);
    expect(root.querySelector('form[action="?/deleteAccount"]')).not.toBeNull();
  });

  it('without an answer there is no notice and the delete form is there', () => {
    const root = mountWith(null);
    expect(root.querySelector('[data-testid="delete-account-confirmation"]')).toBeNull();
    expect(root.querySelector('form[action="?/deleteAccount"]')).not.toBeNull();
  });
});
