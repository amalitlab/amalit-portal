/**
 * portal#3646 — the admin's deletion form on /app/user/[id]: offered to a platform admin only, armed by a reason of
 * 1 to 500 characters AND the typed handle, empty back from a fresh sign-in, the reason kept after a refusal, and
 * gone for good once the mutation answered.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const user = { id: 'user-9', handle: 'bob', urn: 'hrn:user:bob', githubUsername: null, avatarUrl: null };
const data = (over: Record<string, unknown> = {}) => ({ user, heldWorkers: { ok: true, items: [] }, canAdminDelete: true, reauthDelete: false, ...over });
async function show(d: Record<string, unknown>, form?: unknown) {
  const m = mountComponent(Page as never, { data: d, form } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}
const type = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await tick(2); };
const q = <T extends Element>(t: HTMLElement, sel: string) => t.querySelector<T>(sel);

describe('admin deletion form', () => {
  it('is not offered to anyone but a platform admin', async () => {
    const t = await show(data({ canAdminDelete: false }));
    expect(q(t, '[data-testid=admin-delete]')).toBeNull();
    expect(t.textContent).not.toContain('Delete account');
  });

  it('arms only with a reason of 1 to 500 characters and the typed handle', async () => {
    const t = await show(data());
    const submit = () => q<HTMLButtonElement>(t, 'form[action="?/deleteUser"] button[type=submit]')!;
    const reason = q<HTMLTextAreaElement>(t, '#adminDeleteReason')!;
    const confirm = q<HTMLInputElement>(t, '#adminDeleteConfirm')!;
    expect(submit().disabled).toBe(true);
    await type(confirm, 'bob');
    expect(submit().disabled).toBe(true); // handle without a reason
    await type(reason, '   ');
    expect(submit().disabled).toBe(true); // a blank reason
    await type(reason, 'abuse report 4411');
    expect(submit().disabled).toBe(false);
    await type(confirm, 'bo');
    expect(submit().disabled).toBe(true); // reason without the handle
    await type(reason, 'x'.repeat(500));
    await type(confirm, 'bob');
    expect(submit().disabled).toBe(false);
    await type(reason, 'x'.repeat(501));
    expect(submit().disabled).toBe(true); // one over the end
    await type(reason, '😀'.repeat(500));
    expect(submit().disabled).toBe(false); // the server counts code points
  });

  it('back from the fresh sign-in both fields are empty, the notice shows, and nothing is armed', async () => {
    const t = await show(data({ reauthDelete: true }));
    expect(q(t, '[data-testid=admin-delete-reauth]')).not.toBeNull();
    expect(q<HTMLTextAreaElement>(t, '#adminDeleteReason')!.value).toBe('');
    expect(q<HTMLInputElement>(t, '#adminDeleteConfirm')!.value).toBe('');
    expect(q<HTMLButtonElement>(t, 'form button[type=submit]')!.disabled).toBe(true);
  });

  it('after a blocked attempt it names every organization by name and id, keeps the reason and can be armed again', async () => {
    const orgs = [{ id: 'org-1', name: 'Acme' }, { id: 'org-2', name: 'Beta' }];
    const t = await show(data(), { adminDelete: { error: 'sole owner', reason: 'abuse report 4411', blockingOrgs: orgs } });
    const err = q(t, '[data-testid=admin-delete-error]')!.textContent!;
    for (const o of orgs) { expect(err).toContain(o.name); expect(err).toContain(o.id); }
    expect(q<HTMLTextAreaElement>(t, '#adminDeleteReason')!.value).toBe('abuse report 4411');
    expect(q<HTMLButtonElement>(t, 'form button[type=submit]')!.disabled).toBe(true); // armed again only by typing the handle
    await type(q<HTMLInputElement>(t, '#adminDeleteConfirm')!, 'bob');
    expect(q<HTMLButtonElement>(t, 'form button[type=submit]')!.disabled).toBe(false);
  });

  it('after the mutation answered it says deleted and offers no form, with no reload and no re-read', async () => {
    const t = await show(data(), { deleted: { id: 'user-9' } });
    expect(q(t, '[data-testid=admin-delete-done]')).not.toBeNull();
    expect(q(t, 'form[action="?/deleteUser"]')).toBeNull();
  });

  it('where a passkey is asked for it shows the deletion as not done and offers no second submit', async () => {
    const t = await show(data(), { deleteConfirmation: { kind: 'pending', ceremonyUrl: null } });
    expect(q(t, '[data-testid=admin-delete-confirmation]')).not.toBeNull();
    expect(q(t, 'form[action="?/deleteUser"]')).toBeNull();
  });

  it('says why the submit is off, in the words of the refusal, and ties it to the fields and the button', async () => {
    const t = await show(data());
    const why = () => q(t, '#adminDeleteWhy')?.textContent?.trim();
    const reason = q<HTMLTextAreaElement>(t, '#adminDeleteReason')!;
    const confirm = q<HTMLInputElement>(t, '#adminDeleteConfirm')!;
    const submit = q<HTMLButtonElement>(t, 'form button[type=submit]')!;
    expect(why()).toBe('Give a reason.');
    for (const el of [reason, confirm, submit]) expect(el.getAttribute('aria-describedby')).toContain('adminDeleteWhy');
    await type(reason, 'x'.repeat(501));
    expect(why()).toBe('The reason is at most 500 characters.'); // the limit is the one constant, not a second copy
    await type(reason, 'abuse report');
    expect(why()).toBe('Type bob to confirm.');
    await type(confirm, 'bob');
    expect(q(t, '#adminDeleteWhy')).toBeNull(); // nothing to explain once armed
    expect(submit.getAttribute('aria-describedby')).toBeNull();
  });

  it('carries the rendered account id, so the action deletes that one', async () => {
    const t = await show(data());
    expect(q<HTMLInputElement>(t, 'input[name=userId]')!.value).toBe('user-9');
  });

  it('a reason written for one person does not travel to the next profile', async () => {
    const { reactiveProps } = await import('$lib/test/reactiveProps.svelte');
    const props = reactiveProps<{ data: unknown }>({ data: data() });
    const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    await type(q<HTMLTextAreaElement>(m.target, '#adminDeleteReason')!, 'about bob');
    await type(q<HTMLInputElement>(m.target, '#adminDeleteConfirm')!, 'bob');
    props.data = data({ user: { ...user, id: 'user-10', handle: 'carol', urn: 'hrn:user:carol' } });
    await tick(4);
    expect(q<HTMLTextAreaElement>(m.target, '#adminDeleteReason')!.value).toBe('');
    expect(q<HTMLInputElement>(m.target, '#adminDeleteConfirm')!.value).toBe('');
  });

  it('never says the person will see the reason, and says nothing about their Apps', async () => {
    const t = await show(data());
    const text = q(t, '[data-testid=admin-delete]')!.textContent!;
    expect(text).not.toMatch(/will see|be told|be notified/i);
    expect(text).not.toMatch(/\bApps?\b/);
  });
});
