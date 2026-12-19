/**
 * #3328 (hrn:node:hadronmemory.com:specs:cor:dmo:040:03): only an organization owner or a platform admin may grant the owner role, change an
 * owner's role or remove an owner. The page offers those controls to exactly them; the server stays the authority
 * and answers FORBIDDEN to anyone else, so hiding a control here is presentation, not authorization.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import {
  addOrgMemberSchema, impersonateMemberSchema, inviteMemberSchema, leaveOrgSchema,
  removeOrgMemberSchema, updateOrgMemberSchema,
} from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
});

const member = (id: string, name: string, role: string) => ({
  id: `m-${id}`, role, user: { id, name, handle: id, email: null, githubUsername: null, avatarUrl: null },
});
const OTHERS = [member('o2', 'Olga', 'OWNER'), member('u2', 'Ada', 'CONTRIBUTOR')];

/** `me` is the caller. `myRole: null` = not a member of the organization. */
async function mountMembers(myRole: string | null, isPlatformAdmin = false, platformAdminOrgId: string | null = null) {
  const members = [...(myRole ? [member('me', 'Me', myRole)] : []), ...OTHERS];
  setStubPage('https://example.test/app/orgs/org-1/members', { id: 'org-1' });
  const [addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm] = await Promise.all(
    [addOrgMemberSchema, updateOrgMemberSchema, removeOrgMemberSchema, leaveOrgSchema, impersonateMemberSchema, inviteMemberSchema]
      .map((schema) => superValidate(zod4(schema as never), { errors: false })),
  );
  const m = mountComponent(Page as never, {
    data: {
      org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme', members }, platformAdminOrgId,
      currentUserId: 'me', isImpersonating: false, isPlatformAdmin, users: [],
      addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm,
    },
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

const optionValues = (t: HTMLElement, sel: string) =>
  [...t.querySelectorAll<HTMLOptionElement>(`${sel} option`)].map((o) => o.value);
const roleSelect = (t: HTMLElement, userName: string) =>
  [...t.querySelectorAll<HTMLSelectElement>('select[id^="role-"]')]
    .find((s) => t.querySelector(`label[for="${s.id}"]`)?.textContent?.includes(userName)) ?? null;
function menuItems(t: HTMLElement, name: string): string[] {
  const btn = t.querySelector<HTMLButtonElement>(`button[aria-label="Actions for ${name}"]`);
  if (!btn) return [];
  btn.click();
  flushSync();
  const items = [...t.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]')].map((i) => i.textContent?.trim() ?? '');
  btn.click();
  flushSync();
  return items;
}

describe('org members: owner-role controls (#3328)', () => {
  it('(a) an organization owner is offered Owner in Add and Invite, and a role select and Remove on an owner row', async () => {
    const t = await mountMembers('OWNER');
    expect(optionValues(t, '#role')).toContain('OWNER');
    expect(optionValues(t, '#inviteRole')).toContain('OWNER');
    expect(roleSelect(t, 'Olga')).not.toBeNull();
    expect(menuItems(t, 'Olga')).toContain('Remove');
  });

  it('(b) an organization admin is offered no Owner option and no control on an owner row', async () => {
    const t = await mountMembers('ADMIN');
    expect(optionValues(t, '#role')).not.toContain('OWNER');
    expect(optionValues(t, '#inviteRole')).not.toContain('OWNER');
    expect(roleSelect(t, 'Olga')).toBeNull();
    expect(menuItems(t, 'Olga')).not.toContain('Remove');
  });

  it('(c) a platform admin who is not a member is offered everything an owner is', async () => {
    const t = await mountMembers(null, true);
    expect(optionValues(t, '#role')).toContain('OWNER');
    expect(optionValues(t, '#inviteRole')).toContain('OWNER');
    expect(roleSelect(t, 'Olga')).not.toBeNull();
    expect(roleSelect(t, 'Ada')).not.toBeNull();
    expect(menuItems(t, 'Olga')).toContain('Remove');
  });

  it('(d) a reader, and a non-member who is no platform admin, are offered none of it', async () => {
    for (const mine of ['READER', null] as const) {
      const t = await mountMembers(mine, false);
      expect(optionValues(t, '#role')).not.toContain('OWNER');
      expect(optionValues(t, '#inviteRole')).not.toContain('OWNER');
      expect(roleSelect(t, 'Olga')).toBeNull();
      expect(menuItems(t, 'Olga')).not.toContain('Remove');
      t.remove();
    }
  });

  it('(e) the sole owner keeps no select and no menu on their own row', async () => {
    const t = await mountMembers('OWNER');
    expect(roleSelect(t, 'Me')).toBeNull();
    expect(t.querySelector('button[aria-label="Actions for Me"]')).toBeNull();
  });

  it('an omitted Owner option leaves no empty option behind', async () => {
    const t = await mountMembers('ADMIN');
    for (const sel of ['#role', '#inviteRole']) {
      expect(optionValues(t, sel)).toEqual(['READER', 'CONTRIBUTOR', 'ADMIN']);
    }
  });
});

describe('#3355: a non-member platform admin is told which organization this is', () => {
  it('names the organization, once, with its URN, when the layout marked the page', async () => {
    const t = await mountMembers(null, true, 'org-1');
    const head = t.querySelector('[data-testid="platform-admin-org"]');
    expect(head?.textContent).toContain('Acme');
    expect(head?.textContent?.replace(/\s/g, '')).toContain('hrn:org:acme');
  });
  it('shows no such block to an ordinary member', async () => {
    const t = await mountMembers('ADMIN', false);
    expect(t.querySelector('[data-testid="platform-admin-org"]')).toBeNull();
  });
});

// portal#3312: an OWNER grant or invitation the server asked a passkey for is shown as pending, in its own place.
describe('portal#3312 pending OWNER acts', () => {
  async function mountWithForm(formKind: string, confirmation: Record<string, unknown>) {
    setStubPage('https://example.test/app/orgs/org-1/members', { id: 'org-1' });
    const [addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm] = await Promise.all(
      [addOrgMemberSchema, updateOrgMemberSchema, removeOrgMemberSchema, leaveOrgSchema, impersonateMemberSchema, inviteMemberSchema]
        .map((schema) => superValidate(zod4(schema as never), { errors: false })),
    );
    const posted = { id: formKind, valid: true, posted: true, errors: {}, constraints: {}, data: { _kind: formKind, name: '', email: '', memberRole: 'OWNER', userId: '', role: 'OWNER' } };
    const m = mountComponent(Page as never, {
      data: {
        org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme', members: [member('me', 'Me', 'OWNER'), ...OTHERS] }, platformAdminOrgId: null,
        currentUserId: 'me', isImpersonating: false, isPlatformAdmin: false, users: [],
        addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm,
      },
      form: { form: posted, confirmation },
    } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    return m.target;
  }
  const PENDING = { kind: 'pending', ceremonyUrl: 'http://localhost:4000/confirmations/r1' };

  it.each([
    ['addOrgMember', 'add-member-confirmation', 'has not been granted yet'],
    ['updateOrgMember', 'update-member-confirmation', 'has not been granted yet'],
    ['inviteOrgMember', 'invite-member-confirmation', 'has not been created yet'],
  ] as const)('%s: its own notice, pending, with the link, and none of the others', async (kind, testid, phrase) => {
    const t = await mountWithForm(kind, PENDING);
    const notices = [...t.querySelectorAll('[data-testid$="-member-confirmation"]')];
    expect(notices.map((n) => n.getAttribute('data-testid'))).toEqual([testid]);
    expect(notices[0].textContent).toContain(phrase);
    expect(notices[0].querySelector('a')!.getAttribute('href')).toBe('http://localhost:4000/confirmations/r1');
    expect(t.textContent).not.toContain('Member added');
    expect(t.textContent).not.toContain('unique invite link');
  });

  it.each([
    ['addOrgMember', 'add-member-confirmation'],
    ['updateOrgMember', 'update-member-confirmation'],
    ['inviteOrgMember', 'invite-member-confirmation'],
  ] as const)('%s: no passkey, cooling-off and the limit each show in the same place, nothing as done', async (kind, testid) => {
    for (const [confirmation, phrase] of [
      [{ kind: 'registration' }, 'Register a passkey first'],
      [{ kind: 'cooling-off', windowEndsAt: '2026-12-20T12:00:00.000Z' }, '2026-12-20 12:00 UTC'],
      [{ kind: 'limit' }, 'Too many confirmations waiting'],
      [{ kind: 'unavailable' }, 'Sign in as yourself'],
    ] as const) {
      const t = await mountWithForm(kind, confirmation);
      expect(t.querySelector(`[data-testid="${testid}"]`)!.textContent).toContain(phrase);
      expect(t.textContent).not.toContain('Member added');
      expect(t.textContent).not.toContain('unique invite link');
      mounted.pop()!.unmount();
    }
  });

  it('with no answer there is no notice', async () => {
    const clean = await mountMembers('OWNER');
    expect(clean.querySelector('[data-testid$="-member-confirmation"]')).toBeNull();
  });
});
