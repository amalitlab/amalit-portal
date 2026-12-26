/**
 * #3309: a platform admin's controls on a memory a person owns (hadron-server#1734). The server lets the role delete
 * or move such a memory and read or write nothing in it, so the page offers Delete and Transfer there and no
 * write control. The page follows the server's effectiveAccess (canDelete with a PLATFORM_ROLE grant), not a
 * role rule of its own, and offers nothing on a personal or private memory the admin does not own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { OWNER, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));

import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const ADMIN = { ...OWNER, id: 'pat', handle: 'pat', roles: ['ADMIN'] };
const PLATFORM_ROLE = [{ source: 'PLATFORM_ROLE', role: 'ADMIN' }];

type Access = { canDelete: boolean; grants: { source: string; role: string }[]; canWrite?: boolean; canManage?: boolean };

async function mountAs(user: typeof ADMIN | typeof OWNER, graphOverrides: Parameters<typeof settingsGraph>[0], access: Access, extra: Record<string, unknown> = {}) {
  const graph = settingsGraph({ id: 'mem-1', ...graphOverrides });
  const forms = await settingsForms(graph, false, 'mem-1');
  const data = {
    graph, user, ownerUserId: null, owner: null, org: null, allOrgs: [],
    transferCanDelete: access.canDelete, transferGrants: access.grants,
    canWriteMemory: access.canWrite ?? false, canManageMemory: access.canManage ?? false, ...forms, ...extra,
  };
  const props = reactiveProps<Record<string, unknown>>({ data: data as never, form: null as never });
  setStubPage('http://localhost/app/memories/mem-1/settings', { id: 'mem-1' });
  page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
}

const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const deleteButton = () => [...document.querySelectorAll('button')].find((b) => /^delete memory$|^delete$/i.test(text(b)));
const transferSection = () => document.querySelector('#transfer-title');
const live = (el: Element | null | undefined) => !!el && !el.closest('fieldset[disabled]') && !(el as HTMLButtonElement).disabled;

describe('#3309 a platform admin on a memory a person owns', () => {
  const userOwned = { class: 'knowledge' as const, organizationId: null, userId: null };

  it('is offered Delete, and the button is live', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: true, grants: PLATFORM_ROLE, canManage: true });
    const del = deleteButton();
    expect(del, 'Delete is offered').toBeTruthy();
    expect(live(del)).toBe(true);
  });

  it('confirms the delete through the page\'s own ?/delete action', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: true, grants: PLATFORM_ROLE, canManage: true });
    deleteButton()!.click();
    await tick();
    const form = document.querySelector('form[action="?/delete"]');
    expect(form, 'the confirm form posts to ?/delete').toBeTruthy();
    expect(live(form!.querySelector('button[type="submit"]'))).toBe(true);
  });

  it('is offered Transfer, and its controls are live', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: true, grants: PLATFORM_ROLE, canManage: true });
    const title = transferSection();
    expect(title, 'Transfer is offered').toBeTruthy();
    expect(live(document.querySelector('#transfer-ref'))).toBe(true);
  });

  it('is offered a group memory the same way', async () => {
    await mountAs(ADMIN, { ...userOwned, class: 'group' as never }, { canDelete: true, grants: PLATFORM_ROLE, canManage: true });
    expect(live(deleteButton())).toBe(true);
  });

  it('gets no write control: every settings form stays disabled', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: true, grants: PLATFORM_ROLE, canManage: true });
    const writes = [...document.querySelectorAll('button[type="submit"], input[type="submit"]')]
      .filter((b) => live(b) && !b.closest('form[action="?/delete"]') && !b.closest('section[aria-labelledby="transfer-title"]'));
    expect(writes.map(text)).toEqual([]);
    const fields = [...document.querySelectorAll('input:not([type="hidden"]), textarea, select')]
      .filter((f) => !f.closest('section[aria-labelledby="transfer-title"]') && !f.closest('form[action="?/delete"]'));
    expect(fields.filter(live).map((f) => f.getAttribute('name') ?? f.id)).toEqual([]);
  });

  it('is offered nothing while impersonating, even with the server\'s grant', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: true, grants: PLATFORM_ROLE, canManage: true }, { impersonation: { userId: 'owner-1' } });
    expect(deleteButton()).toBeUndefined();
    expect(live(document.querySelector('#transfer-ref'))).toBe(false);
  });

  it('is offered nothing when the server does not grant canDelete', async () => {
    await mountAs(ADMIN, userOwned, { canDelete: false, grants: [] });
    expect(deleteButton()).toBeUndefined();
    expect(transferSection()).toBeNull();
  });

  it('is offered nothing on a personal memory of another user', async () => {
    await mountAs(ADMIN, { class: 'personal' as never, organizationId: null, userId: 'someone-else' }, { canDelete: true, grants: PLATFORM_ROLE });
    expect(deleteButton()).toBeUndefined();
    expect(transferSection()).toBeNull();
  });

  it('is offered nothing on a private memory of another user', async () => {
    await mountAs(ADMIN, { class: 'private' as never, organizationId: null, userId: 'someone-else' }, { canDelete: true, grants: PLATFORM_ROLE });
    expect(deleteButton()).toBeUndefined();
    expect(transferSection()).toBeNull();
  });
});

describe('#3309 the fieldset split changes nothing for anyone else', () => {
  const org = { class: 'knowledge' as const, organizationId: 'org-1', userId: null };
  const GRANTEE = { ...OWNER, id: 'grantee', roles: [] as string[] };
  const grant = [{ source: 'PRINCIPAL_GRANT', role: 'memory.delete' }];

  it('keeps Transfer disabled for a delete-grantee with no write access, as before', async () => {
    await mountAs(GRANTEE, org, { canDelete: true, grants: grant, canWrite: false });
    expect(document.querySelector('#transfer-ref')).toBeTruthy();
    expect(live(document.querySelector('#transfer-ref'))).toBe(false);
  });

  it('keeps Transfer live for the same grantee who can write', async () => {
    await mountAs(GRANTEE, org, { canDelete: true, grants: grant, canWrite: true });
    expect(live(document.querySelector('#transfer-ref'))).toBe(true);
  });

  it('keeps Transfer disabled while impersonating', async () => {
    await mountAs(GRANTEE, org, { canDelete: true, grants: grant, canWrite: true }, { impersonation: { userId: 'x' } });
    expect(live(document.querySelector('#transfer-ref'))).toBe(false);
  });
});

describe('#3309 a person who is not a platform admin', () => {
  it('is offered nothing on a memory another person owns when the server grants nothing', async () => {
    await mountAs({ ...OWNER, id: 'stranger', roles: [] }, { class: 'knowledge' as const, organizationId: null, userId: null }, { canDelete: false, grants: [] });
    expect(deleteButton()).toBeUndefined();
  });
});
