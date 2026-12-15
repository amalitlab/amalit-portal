/**
 * portal#3325: a member's role select shows the role the server CONFIRMED, never the one just
 * picked. While the update is in flight and after a refusal it shows the stored role; on
 * success it shows the newly confirmed one. The picked role still travels in the one request.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppMembersPanel from './AppMembersPanel.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const REFUSAL = 'An owner of an organization’s App must be a member of that organization. Pick another role, or add the person to the organization first.';
const bo = {
  appId: 'a1', userId: 'u2', role: 'member',
  user: { id: 'u2', handle: 'bo', githubUsername: 'bo', name: 'Bo', avatarUrl: null, email: null },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
};

async function mountPanel() {
  const app = {
    id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: 'o1', agentId: 'ag1',
    agent: { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles: ['owner', 'member'], maxMembers: 'unlimited' } },
    agents: [], availableMemberRoles: ['owner', 'member'],
  };
  const props = reactiveProps({
    app, members: [bo] as unknown[], membersError: false, membersWithheld: false,
    addMemberForm: await superValidate(zod4(addAppMemberSchema), { errors: false }),
    ensureMemberForm: await superValidate(zod4(ensureAppMemberSchema), { errors: false, id: 'ensure-member' }),
    removeMemberForm: await superValidate(zod4(removeAppMemberSchema), { errors: false }),
    form: null,
  });
  const m = mountComponent(AppMembersPanel as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return { target: m.target, props };
}

/** Pick `role` in Bo's select the way a user does, and start the submit it triggers. */
async function pick(target: HTMLElement, role: string) {
  const select = target.querySelector<HTMLSelectElement>('select[data-user-id="u2"]')!;
  const form = select.form!;
  select.value = role;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await tick(2);
  const sent: FormData[] = [];
  const deliver = await beginEnhanced(form, { onSend: (body) => sent.push(body) });
  return { select, deliver, sent };
}

const answer = (message: { type: 'error' | 'success'; text: string }, status: 200 | 400) => ({
  type: status === 200 ? ('success' as const) : ('failure' as const),
  status,
  data: { form: { id: 'ensure-member', valid: true, posted: true, errors: {}, data: { _kind: 'ensureAppMember', userId: 'u2', role: 'owner' }, message } },
});

describe('App members panel: the role select shows the confirmed role (portal#3325)', () => {
  it('shows the stored role while the update is in flight, and sends the picked role once', async () => {
    const { target } = await mountPanel();
    const { select, sent } = await pick(target, 'owner');
    expect(select.value).toBe('member');
    expect(sent).toHaveLength(1);
    expect(sent[0].get('role')).toBe('owner');
    expect(sent[0].get('userId')).toBe('u2');
  });

  it('keeps the stored role after a refusal and still shows the refusal text', async () => {
    const { target } = await mountPanel();
    const { select, deliver, sent } = await pick(target, 'owner');
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(3);
    expect(select.value).toBe('member');
    expect(target.textContent).toContain(REFUSAL);
    expect(sent).toHaveLength(1);
  });

  it('shows the newly confirmed role once the server answers success', async () => {
    const { target, props } = await mountPanel();
    const { deliver, sent } = await pick(target, 'owner');
    // What the page does after a successful action: reload the members with the confirmed role.
    props.members = [{ ...bo, role: 'owner' }];
    await deliver(answer({ type: 'success', text: 'Member updated.' }, 200));
    await tick(3);
    expect(target.querySelector<HTMLSelectElement>('select[data-user-id="u2"]')!.value).toBe('owner');
    expect(sent).toHaveLength(1);
  });
});
