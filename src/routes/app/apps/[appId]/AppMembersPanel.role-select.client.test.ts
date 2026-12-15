/**
 * portal#3325: a member's role select shows the role the server CONFIRMED, never the one just
 * picked. While the update is in flight and after a refusal it shows the stored role; on
 * success it shows the newly confirmed one. The picked role still travels in the one request.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppMembersPanel from './AppMembersPanel.svelte';
import { addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const REFUSAL = 'An owner of an organization’s App must be a member of that organization. Pick another role, or add the person to the organization first.';
const bo = {
  appId: 'a1', userId: 'u2', role: 'member',
  user: { id: 'u2', handle: 'bo', githubUsername: 'bo', name: 'Bo', avatarUrl: null, email: null },
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: null,
};

async function mountPanel(storedRole = 'member') {
  const app = {
    id: 'a1', name: 'Digest', urn: 'hrn:app:acme.com:digest', organizationId: 'o1', agentId: 'ag1',
    agent: { id: 'ag1', urn: 'hrn:agent:acme.com:one', name: 'One', installationPolicy: { memberRoles: ['owner', 'member'], maxMembers: 'unlimited' } },
    agents: [], availableMemberRoles: ['owner', 'member'],
  };
  const props = reactiveProps({
    app, members: [{ ...bo, role: storedRole }] as unknown[], membersError: false, membersWithheld: false,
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

/**
 * Pick `role` in Bo's select the way a user does. The submit is observed where the change event causes it:
 * `requestSubmit` is spied BEFORE the change is dispatched, and the FormData is read at the moment of the call.
 */
async function pick(target: HTMLElement, role: string, focusSelect = false) {
  const select = target.querySelector<HTMLSelectElement>('select[data-user-id="u2"]')!;
  const form = select.form!;
  const submits: FormData[] = [];
  vi.spyOn(form, 'requestSubmit').mockImplementation(() => {
    submits.push(new FormData(form));
  });
  if (focusSelect) select.focus();
  select.value = role;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await tick(2);
  // The enhanced submit superforms handed kit starts now, as the browser's submit event would have started it.
  // The send the enhanced form makes for that change: its body is built from the form as the change left it.
  const sends: FormData[] = [];
  const deliver = await beginEnhanced(form, { onSend: (body) => sends.push(body) });
  await tick(2);
  return { select, form, deliver, submits, sends };
}

const answer = (message: { type: 'error' | 'success'; text: string }, status: 200 | 400) => ({
  type: status === 200 ? ('success' as const) : ('failure' as const),
  status,
  data: { form: { id: 'ensure-member', valid: true, posted: true, errors: {}, data: { _kind: 'ensureAppMember', userId: 'u2', role: 'owner' }, message } },
});
const roleOf = (target: HTMLElement) => target.querySelector<HTMLSelectElement>('select[data-user-id="u2"]')!.value;

describe('App members panel: the role select shows the confirmed role (portal#3325)', () => {
  it('one change submits once, carrying the picked role and user, and the select shows the stored role while it is in flight', async () => {
    const { target } = await mountPanel();
    const { select, submits, sends } = await pick(target, 'owner');
    expect(select.value).toBe('member');
    expect(sends).toHaveLength(1);
    expect(sends[0].getAll('role')).toEqual(['owner']);
    expect(sends[0].getAll('userId')).toEqual(['u2']);
    expect(submits).toHaveLength(1);
    expect(submits[0].getAll('role')).toEqual(['owner']);
    expect(submits[0].getAll('userId')).toEqual(['u2']);
  });

  it('says what is saving beside that row’s select, and stops saying it once the answer is in', async () => {
    const { target } = await mountPanel();
    const { deliver } = await pick(target, 'owner');
    expect(target.textContent).toContain('Saving owner…');
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(3);
    expect(target.textContent).not.toContain('Saving');
  });

  it('keeps the stored role after a refusal, still shows the refusal text, and sent one request', async () => {
    const { target } = await mountPanel();
    const { select, deliver, submits } = await pick(target, 'owner');
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(3);
    expect(select.value).toBe('member');
    expect(target.textContent).toContain(REFUSAL);
    expect(submits).toHaveLength(1);
  });

  it('shows the stored role after a success until the member list reloads, then the confirmed role', async () => {
    const { target, props } = await mountPanel();
    const { deliver, submits } = await pick(target, 'owner');
    await deliver(answer({ type: 'success', text: 'Member updated.' }, 200));
    await tick(3);
    expect(roleOf(target)).toBe('member');
    // What the page does after a successful action: reload the members with the confirmed role.
    props.members = [{ ...bo, role: 'owner' }];
    await tick(3);
    expect(roleOf(target)).toBe('owner');
    expect(submits).toHaveLength(1);
  });

  it('a role the App no longer offers is shown as the stored role, in flight and after a refusal', async () => {
    const { target } = await mountPanel('legacy');
    const select = target.querySelector<HTMLSelectElement>('select[data-user-id="u2"]')!;
    expect(select.value).toBe('legacy');
    const { deliver } = await pick(target, 'owner');
    expect(select.value).toBe('legacy');
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(3);
    expect(select.value).toBe('legacy');
    expect(select.querySelector<HTMLOptionElement>('option[value="legacy"]')!.disabled).toBe(true);
  });
});

describe('App members panel: focus after a role change (portal#3325)', () => {
  it('returns focus to that row’s select when the request settles and kit has moved focus to the page', async () => {
    const { target } = await mountPanel();
    const { select, deliver } = await pick(target, 'owner', true);
    expect(document.activeElement).toBe(select);
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(4);
    expect(document.activeElement).toBe(select);
  });

  it('leaves focus alone when the reader has moved on', async () => {
    const { target } = await mountPanel();
    const { select, deliver } = await pick(target, 'owner', true);
    // A control outside the panel: while the request runs the reader moves on to something else on the page.
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();
    await deliver(answer({ type: 'error', text: REFUSAL }, 400));
    await tick(4);
    // Kit's own reset to the body is not ours to undo; what matters is that the select did not take focus back.
    expect(document.activeElement).not.toBe(select);
    elsewhere.remove();
  });
});
