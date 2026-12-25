// portal#3644: a revoke the server refused because the session is read-only says so inside the dialog.
// Confirm is disabled by a stated rule: the refusal is the session's, so a second try cannot succeed. Cancel stays and
// closes the dialog. The banner behind the dialog stays quiet while it is open, so the sentence is shown once.
//
// jsdom has no layout, so `offsetWidth` is mocked or the focus trap's rendered-ness filter drops every control.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { impersonationReadOnlySentence } from '$lib/impersonation-read-only';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

let mounted: ReturnType<typeof mountComponent> | undefined;
let pageProps: { form: unknown } | undefined;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this instanceof HTMLInputElement && this.type === 'hidden' ? 0 : 100;
  });
});
afterEach(() => { mounted?.unmount(); mounted = undefined; vi.restoreAllMocks(); resetNavigationCalls(); });

const key = (id: string) =>
  ({ id, keyPreview: `pv${id}`, label: `label-${id}`, createdAt: '2026-10-28T00:00:00Z', lastUsedAt: null, revokedAt: null, hiddenAt: null, issuedVia: 'portal' });

async function openRevokeDialog() {
  setStubPage('http://localhost/app/account/api-keys');
  const props = reactiveProps({
    data: {
      keys: [key('live')], includeHidden: false, deleteTarget: null,
      form: await superValidate({}, zod4(createUserApiKeySchema), { errors: false }),
      revokeForm: await superValidate({}, zod4(revokeUserApiKeySchema), { errors: false }),
    } as Record<string, unknown>,
    form: null as unknown,
  });
  pageProps = props as unknown as { form: unknown };
  mounted = mountComponent(Page as never, props as never);
  await tick(2);
  const trigger = mounted.target.querySelector<HTMLButtonElement>('[data-key-id="live"] button[aria-haspopup="menu"]')!;
  trigger.focus(); trigger.click(); await tick(2);
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((x) => x.textContent?.trim() === 'Revoke')!.click();
  await tick(3);
  return document.querySelector<HTMLElement>('[data-testid="revoke-confirm"]')!;
}
const yes = () => document.querySelector<HTMLButtonElement>('[data-testid="revoke-confirm-yes"]')!;
const cancelOf = (d: HTMLElement) => [...d.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
const dialog = () => document.querySelector<HTMLElement>('[data-testid="revoke-confirm"]');
const banner = () => document.querySelector('[data-testid="revoke-action-error"]');

async function refuse(d: HTMLElement, message: Record<string, unknown>) {
  const answered = await superValidate({ _kind: 'revokeUserApiKey', id: 'live' }, zod4(revokeUserApiKeySchema));
  const data = { form: { ...answered, message } };
  // What the browser does with a refusal: superforms takes the message, and kit hands the action data to the page as `form`.
  // `update` is kit's own step: it resets focus to <body> after an action, and the Confirm that held it is about to go disabled.
  await submitEnhancedWithResult(d.querySelector('form')!, { type: 'failure', status: 403, data }, { update: async () => { (document.activeElement as HTMLElement | null)?.blur(); } });
  pageProps!.form = data;
  await tick(3);
}

describe('portal#3644: a read-only refusal of a revoke', () => {
  it('shows the sentence inside the dialog, disables Confirm, and keeps Cancel', async () => {
    const d = await openRevokeDialog();
    expect(yes().disabled).toBe(false);
    expect(d.querySelector('[data-testid="revoke-read-only"]')).toBeNull();
    const region0 = d.querySelector('[data-testid="revoke-read-only-region"]');
    expect(region0, 'the live region is there before any refusal, empty').not.toBeNull();
    expect(region0?.textContent?.trim()).toBe('');
    yes().focus();
    await refuse(d, { type: 'error', text: impersonationReadOnlySentence(), readOnly: true });
    const sentence = d.querySelector('[data-testid="revoke-read-only"]');
    expect(sentence?.textContent?.trim()).toBe(impersonationReadOnlySentence());
    // The sentence arrives inside a region that was mounted with the dialog (portal#2344), so it is announced.
    const region = d.querySelector('[data-testid="revoke-read-only-region"]');
    expect(region?.getAttribute('role')).toBe('status');
    expect(region?.contains(sentence ?? null)).toBe(true);
    expect(document.activeElement, 'focus moves to Cancel when Confirm turns disabled').toBe(cancelOf(d));
    expect(yes().disabled).toBe(true);
    expect(banner(), 'the sentence is shown once: the banner behind the dialog stays quiet').toBeNull();
    [...d.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    await tick(2);
    expect(dialog()).toBeNull();
  });

  it('after Cancel the sentence stays on the page as a neutral banner, not a red one', async () => {
    const d = await openRevokeDialog();
    await refuse(d, { type: 'error', text: impersonationReadOnlySentence(), readOnly: true });
    [...d.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.click();
    await tick(2);
    expect(banner()?.textContent?.trim()).toBe(impersonationReadOnlySentence());
    expect(banner()?.className).not.toContain('red');
  });

  it('any other refusal keeps Confirm enabled and the red banner behind the dialog', async () => {
    const d = await openRevokeDialog();
    await refuse(d, { type: 'error', text: 'Could not revoke API key.' });
    expect(d.querySelector('[data-testid="revoke-read-only"]')).toBeNull();
    expect(yes().disabled).toBe(false);
    expect(banner()?.textContent?.trim()).toBe('Could not revoke API key.');
    expect(banner()?.className).toContain('red');
  });
});
