/**
 * portal#3646 item 8 — after the mutation answered, the form's own result handler must NOT reload the page's data:
 * the reload reads the deleted account by its reference, gets nothing and 404s over the "deleted" view.
 * The default `update()` of SvelteKit runs invalidateAll after a success, so the handler has to switch it off.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';

const captured: { submit?: () => unknown } = {};
vi.mock('$app/forms', () => ({
  enhance: (_form: HTMLFormElement, submit?: () => unknown) => { captured.submit = submit; return { destroy() {} }; },
}));
import Page from './+page.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const user = { id: 'user-9', handle: 'bob', urn: 'hrn:user:bob', githubUsername: null, avatarUrl: null };
const type = async (el: HTMLInputElement | HTMLTextAreaElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); await tick(2); };

describe('admin deletion result handler', () => {
  it('after a refused attempt the typed handle is cleared and the reason stays, so it can be armed again', async () => {
    const m = mountComponent(Page as never, { data: { user, heldWorkers: { ok: true, items: [] }, canAdminDelete: true, reauthDelete: false } } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    const reason = m.target.querySelector<HTMLTextAreaElement>('#adminDeleteReason')!;
    const confirm = m.target.querySelector<HTMLInputElement>('#adminDeleteConfirm')!;
    await type(reason, 'abuse report');
    await type(confirm, 'bob');
    const after = (await (captured.submit!() as Promise<(a: { update: (o: unknown) => Promise<void> }) => Promise<void>>));
    await after({ update: async () => {} });
    await tick(2);
    expect(confirm.value).toBe('');
    expect(reason.value).toBe('abuse report');
    expect(m.target.querySelector<HTMLButtonElement>('form button[type=submit]')!.disabled).toBe(true);
  });

  it('applies the answer without invalidating the page data, and without resetting the form', async () => {
    const user = { id: 'user-9', handle: 'bob', urn: 'hrn:user:bob', githubUsername: null, avatarUrl: null };
    mounted.push(mountComponent(Page as never, { data: { user, heldWorkers: { ok: true, items: [] }, canAdminDelete: true, reauthDelete: false } } as never) as never);
    await tick(2);
    const after = (await (captured.submit!() as Promise<(a: { update: (o: unknown) => Promise<void> }) => Promise<void>>));
    const update = vi.fn(async () => {});
    await after({ update });
    expect(update).toHaveBeenCalledWith({ reset: false, invalidateAll: false });
  });
});
