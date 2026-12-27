/** amalit-portal#3700: the section appears on the account page only when the server's read was served. */
import { afterEach, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { accountProfileSchema } from './schema';

let cleanup: (() => void) | undefined;
afterEach(() => { cleanup?.(); });
const mount = async (signIns: unknown) => {
  const form = await superValidate({ name: 'Ada', handle: 'ada', email: 'ada@example.test' }, zod4(accountProfileSchema), { errors: false });
  const m = mountComponent(Page as never, { data: { user: { id: 'u1', name: 'Ada', email: 'ada@example.test', handle: 'ada', roles: [] }, form, passkeysUrl: Promise.resolve(null), signIns, reauthDelete: false }, form: null } as never);
  cleanup = m.unmount;
  return m.target;
};

it('shows the sign-in providers when the server gave them', async () => {
  const root = await mount({ signIns: [{ provider: 'GOOGLE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }], hasEmail: true, connectable: ['APPLE'] });
  expect(root.querySelector('[data-testid="sign-in-providers"]')).not.toBeNull();
  expect(root.textContent).toContain('Sign-in providers');
});
it('shows no section, and no other change to the page, when the read was not served', async () => {
  const root = await mount(null);
  expect(root.querySelector('[data-testid="sign-in-providers"]')).toBeNull();
  expect(root.textContent).not.toContain('Sign-in providers');
  expect(root.textContent).toContain('Danger');
});
