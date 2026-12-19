/**
 * portal#3312 — the API-keys page after a mint the server asked a passkey for: pending, a link, no key.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { createUserApiKeySchema, revokeUserApiKeySchema } from './schema';

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => mounted?.unmount());

async function mount(form: Record<string, unknown> | null) {
  setStubPage('http://localhost/app/account/api-keys');
  const createForm = await superValidate({}, zod4(createUserApiKeySchema), { errors: false });
  const revokeForm = await superValidate({}, zod4(revokeUserApiKeySchema), { errors: false });
  mounted = mountComponent(Page as never, { data: { keys: [], includeHidden: false, form: createForm, revokeForm }, form } as never);
  await tick(2);
  return mounted.target;
}

describe('portal#3312 API keys page', () => {
  it('a pending mint shows the notice with the link and no key reveal', async () => {
    const root = await mount({ confirmation: { kind: 'pending', ceremonyUrl: 'https://hadronmemory.com/confirmations/r1' } });
    const notice = root.querySelector('[data-testid="api-key-confirmation"]')!;
    expect(notice.textContent).toContain('has not been created yet');
    expect(notice.querySelector('a')!.getAttribute('href')).toBe('https://hadronmemory.com/confirmations/r1');
    expect(root.querySelector('[data-testid="raw-key-reveal"], [data-testid="raw-key"]')).toBeNull();
    expect(root.textContent).not.toContain('hdr_user_');
  });

  it('no passkey says to register first', async () => {
    const root = await mount({ confirmation: { kind: 'registration' } });
    expect(root.querySelector('[data-testid="api-key-confirmation"]')!.textContent).toContain('Register a passkey first');
  });

  it('a key returned by a server that acts in the call still shows, with no notice', async () => {
    const root = await mount({ success: 'mint', rawKey: 'hdr_user_synthetic', userApiKey: { id: 'k1' } });
    expect(root.querySelector('[data-testid="api-key-confirmation"]')).toBeNull();
    expect(root.textContent).toContain('hdr_user_synthetic');
  });
});
