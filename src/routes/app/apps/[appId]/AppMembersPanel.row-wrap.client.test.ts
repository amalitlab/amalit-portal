/**
 * portal#3336, portal#3357: the line under a member's name (GitHub handle, else email) must be
 * able to break, inside a word only when it has to, so an unbroken address stays in its column instead of painting over the role select
 * and the "Saving" line. jsdom has no layout: this pins the class; the geometry is checked in
 * real Chromium by scripts/test-members-panel-email-layout.mjs.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import AppMembersPanel from './AppMembersPanel.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

async function mountRow(user: { githubUsername: string | null; email: string | null }) {
  const app = {
    id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: 'o1', agentId: 'ag1',
    agent: { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles: ['owner', 'member'], maxMembers: 'unlimited' } },
    agents: [], availableMemberRoles: ['owner', 'member'],
  };
  const members = [{ appId: 'a1', userId: 'u2', role: 'member', user: { id: 'u2', handle: 'bo', name: 'Bo', avatarUrl: null, ...user }, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null }];
  const m = mountComponent(AppMembersPanel as never, {
    app, members, membersError: false, membersWithheld: false,
    addMemberForm: await superValidate(zod4(addAppMemberSchema), { errors: false }),
    ensureMemberForm: await superValidate(zod4(ensureAppMemberSchema), { errors: false, id: 'ensure-member' }),
    removeMemberForm: await superValidate(zod4(removeAppMemberSchema), { errors: false }),
    form: null,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

const lineWith = (target: HTMLElement, text: string) => [...target.querySelectorAll('p')].find((p) => p.textContent?.trim() === text)!;

describe('App members panel: the line under the name can break (portal#3336, portal#3357)', () => {
  it('breaks a long email', async () => {
    const email = 'ada.lovelace.with.a.long.address@example-organization.com';
    const target = await mountRow({ githubUsername: null, email });
    expect(lineWith(target, email).classList.contains('wrap-anywhere')).toBe(true);
  });

  it('breaks a long GitHub handle', async () => {
    const handle = 'a'.repeat(39);
    const target = await mountRow({ githubUsername: handle, email: null });
    expect(lineWith(target, `@${handle}`).classList.contains('wrap-anywhere')).toBe(true);
  });
});
