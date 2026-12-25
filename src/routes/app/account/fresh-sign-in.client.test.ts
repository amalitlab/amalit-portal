/**
 * portal#3645 — back from a fresh sign-in the delete-account confirmation is open with a line saying why, and
 * nothing is deleted: the typed confirmation is empty and the submit stays disabled until the person types DELETE.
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

function mountWith(reauthDelete: boolean) {
  const m = mountComponent(Page as never, { data: { user, form: profileForm, passkeysUrl: Promise.resolve(null), reauthDelete }, form: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  flushSync();
  return m.target;
}

describe('portal#3645 returning from a fresh sign-in', () => {
  it('opens the confirmation with the reason, an empty confirm field and a disabled submit', () => {
    const root = mountWith(true);
    expect(root.querySelector('details')!.open).toBe(true);
    const line = root.querySelector('[data-testid="delete-account-reauth"]')!;
    expect(line.textContent).toContain('You signed in again');
    expect((root.querySelector('form[action="?/deleteAccount"] input[name="confirm"]') as HTMLInputElement).value).toBe('');
    expect((root.querySelector('form[action="?/deleteAccount"] button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });

  it('is quiet on an ordinary visit: closed, no line', () => {
    const root = mountWith(false);
    expect(root.querySelector('details')!.open).toBe(false);
    expect(root.querySelector('[data-testid="delete-account-reauth"]')).toBeNull();
  });
});
