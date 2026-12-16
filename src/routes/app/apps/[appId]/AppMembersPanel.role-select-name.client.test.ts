/**
 * portal#3331: every member's role select has an accessible name, "Role for {label}", where {label} is the very
 * text the row shows (name, then githubUsername, then email, then "Unknown user {id}"). The id tail is the shortest
 * tail of userId, at least 6 characters, that is unique among the members with no identity (Uma's amended ruling).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppMembersPanel from './AppMembersPanel.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

type Who = { name?: string | null; githubUsername?: string | null; email?: string | null; avatarUrl?: string | null };
const member = (userId: string, who: Who = {}) => ({
  appId: 'a1', userId, role: 'member',
  user: { id: userId, handle: null, githubUsername: who.githubUsername ?? null, name: who.name ?? null, avatarUrl: who.avatarUrl ?? null, email: who.email ?? null },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
});

async function mountPanel(members: unknown[], memberRoles: string[] = ['owner', 'member']) {
  const app = {
    id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: 'o1', agentId: 'ag1',
    agent: { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles, maxMembers: 'unlimited' } },
    agents: [], availableMemberRoles: memberRoles,
  };
  const props = reactiveProps({
    app, members, membersError: false, membersWithheld: false,
    addMemberForm: await superValidate(zod4(addAppMemberSchema), { errors: false }),
    ensureMemberForm: await superValidate(zod4(ensureAppMemberSchema), { errors: false, id: 'ensure-member' }),
    removeMemberForm: await superValidate(zod4(removeAppMemberSchema), { errors: false }),
    form: null,
  });
  const m = mountComponent(AppMembersPanel as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

/** The accessible name the way the platform resolves it: aria-labelledby, then the associated label, then aria-label. */
function accessibleName(el: HTMLSelectElement): string {
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '').join(' ').trim();
  const labels = Array.from(el.labels ?? []);
  if (labels.length) return labels.map((l) => l.textContent ?? '').join(' ').trim();
  return (el.getAttribute('aria-label') ?? '').trim();
}

const selectFor = (target: HTMLElement, userId: string) => target.querySelector<HTMLSelectElement>(`select[data-user-id="${userId}"]`)!;
const nameOf = (target: HTMLElement, userId: string) => accessibleName(selectFor(target, userId));
const rowText = (target: HTMLElement, userId: string) => selectFor(target, userId).closest('div.flex')!.querySelector('p.font-medium')!.textContent!.trim();

describe('a member role select has an accessible name (portal#3331)', () => {
  it('names each select for its own member, and the names are pairwise distinct', async () => {
    const t = await mountPanel([member('u1', { name: 'Ada' }), member('u2', { name: 'Bo' }), member('u3', { name: 'Cy' })]);
    expect(nameOf(t, 'u1')).toBe('Role for Ada');
    expect(nameOf(t, 'u2')).toBe('Role for Bo');
    expect(nameOf(t, 'u3')).toBe('Role for Cy');
    expect(new Set(['u1', 'u2', 'u3'].map((u) => nameOf(t, u))).size).toBe(3);
  });

  it.each([
    ['name', { name: 'Ada', githubUsername: 'ada-gh', email: 'ada@example.test' }, 'Ada'],
    ['githubUsername', { githubUsername: 'ada-gh', email: 'ada@example.test' }, 'ada-gh'],
    ['email', { email: 'ada@example.test' }, 'ada@example.test'],
  ])('uses the %s tier, the same text the row shows', async (_tier, who, label) => {
    const t = await mountPanel([member('u1', who as Who)]);
    expect(rowText(t, 'u1')).toBe(label);
    expect(nameOf(t, 'u1')).toBe(`Role for ${label}`);
  });

  it('a member with no identity is "Unknown user" plus the last 6 characters of the id, in the row, the select name and the avatar alt', async () => {
    const t = await mountPanel([member('user-a1b2c3d4e5f6')]);
    expect(rowText(t, 'user-a1b2c3d4e5f6')).toBe('Unknown user d4e5f6');
    expect(nameOf(t, 'user-a1b2c3d4e5f6')).toBe('Role for Unknown user d4e5f6');
    expect(t.textContent).not.toMatch(/Unknown(?! user)/);
  });

  it('the avatar alt is the same label, for a named member and for an identity-less one', async () => {
    const t = await mountPanel([member('u1', { name: 'Ada', avatarUrl: 'https://img.test/a.png' }), member('user-a1b2c3d4e5f6', { avatarUrl: 'https://img.test/b.png' })]);
    expect(t.querySelector<HTMLImageElement>('img[src="https://img.test/a.png"]')!.alt).toBe('Ada');
    expect(t.querySelector<HTMLImageElement>('img[src="https://img.test/b.png"]')!.alt).toBe('Unknown user d4e5f6');
  });

  it('a blank name or username falls through to the next tier, as an absent one does', async () => {
    const t = await mountPanel([member('u1', { name: '   ', githubUsername: '', email: 'ada@example.test' })]);
    expect(rowText(t, 'u1')).toBe('ada@example.test');
    expect(nameOf(t, 'u1')).toBe('Role for ada@example.test');
  });

  it('keeps the name on a select whose stored role the App no longer offers', async () => {
    const t = await mountPanel([{ ...member('u1', { name: 'Ada' }), role: 'retired' }]);
    expect(nameOf(t, 'u1')).toBe('Role for Ada');
  });

  it('shows no member select for an empty roster', async () => {
    const t = await mountPanel([]);
    expect(t.querySelector('select[data-user-id]')).toBeNull();
  });

  it('shows the suffix even for a single identity-less member, and the bare "Unknown" is gone', async () => {
    const t = await mountPanel([member('u-000001'), member('u1', { name: 'Ada' })]);
    expect(rowText(t, 'u-000001')).toMatch(/^Unknown user \S+$/);
  });

  it('two identity-less members with distinct tails get distinct names, each tied to its own select', async () => {
    const t = await mountPanel([member('xxxxxxaaaaaa'), member('xxxxxxbbbbbb')]);
    expect(nameOf(t, 'xxxxxxaaaaaa')).toBe('Role for Unknown user aaaaaa');
    expect(nameOf(t, 'xxxxxxbbbbbb')).toBe('Role for Unknown user bbbbbb');
  });

  it('two identity-less members whose ids share a 6-character tail lengthen the tail until the names differ', async () => {
    const t = await mountPanel([member('aaaa-1-zzzzzz'), member('aaaa-2-zzzzzz'), member('other-q1w2e3')]);
    const a = nameOf(t, 'aaaa-1-zzzzzz');
    const b = nameOf(t, 'aaaa-2-zzzzzz');
    expect(a).toBe('Role for Unknown user 1-zzzzzz');
    expect(b).toBe('Role for Unknown user 2-zzzzzz');
    // the group is lengthened as one, so the third keeps the same length rule: its own tail at that length
    expect(nameOf(t, 'other-q1w2e3')).toBe('Role for Unknown user r-q1w2e3');
    expect(new Set([a, b, nameOf(t, 'other-q1w2e3')]).size).toBe(3);
  });

  it('members who share the same real label get the same name: no suffix is added there', async () => {
    const t = await mountPanel([member('u1', { name: 'Sam' }), member('u2', { name: 'Sam' })]);
    expect(nameOf(t, 'u1')).toBe('Role for Sam');
    expect(nameOf(t, 'u2')).toBe('Role for Sam');
  });

  it('renders no select, so needs no name, when the App offers no member roles', async () => {
    const t = await mountPanel([member('u1', { name: 'Ada' })], []);
    expect(t.querySelector('select[data-user-id]')).toBeNull();
  });
});
