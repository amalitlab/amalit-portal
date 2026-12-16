/**
 * portal#3329: an organization member's role select shows the role the server CONFIRMED.
 * While the update is in flight and after a refusal (any code) it shows the stored role; on
 * success it shows the newly confirmed one. The picked role travels in the one request.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';
import { addOrgMemberSchema, impersonateMemberSchema, inviteMemberSchema, leaveOrgSchema, removeOrgMemberSchema, updateOrgMemberSchema } from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  vi.restoreAllMocks();
  while (mounted.length) mounted.pop()!.unmount();
  resetKitAppliedResults();
});

const member = (id: string, role: string) => ({ role, user: { id, name: id, handle: id, email: null, githubUsername: null, avatarUrl: null } });
const membersWith = (boRole: string) => [member('me', 'OWNER'), member('bo', boRole)];

async function mountPage() {
  setStubPage('https://example.test/app/orgs/o1/members', { id: 'o1' });
  const [addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm] = await Promise.all(
    [addOrgMemberSchema, updateOrgMemberSchema, removeOrgMemberSchema, leaveOrgSchema, impersonateMemberSchema, inviteMemberSchema].map((schema) => superValidate(zod4(schema as never), { errors: false })),
  );
  const data = (boRole: string) => ({
    org: { id: 'o1', name: 'Acme', members: membersWith(boRole) },
    currentUserId: 'me', isImpersonating: false, users: [],
    addForm, updateForm, removeForm, leaveForm, impersonateForm, inviteForm,
  });
  const props = reactiveProps({ data: data('READER') as unknown, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  /** What the page does after a successful action: the load answers with the confirmed role. */
  const reload = async (boRole: string) => {
    props.data = data(boRole);
    await tick(3);
  };
  return { target: m.target, reload };
}

const boSelect = (target: HTMLElement) => target.querySelector<HTMLSelectElement>('select[data-user-id="bo"]')!;

/** Pick `role` in Bo's select and start the enhanced send, reading each body at the moment it is made. */
async function pick(target: HTMLElement, role: string) {
  const select = boSelect(target);
  const form = select.form!;
  const submits: FormData[] = [];
  vi.spyOn(form, 'requestSubmit').mockImplementation(() => {
    submits.push(new FormData(form));
  });
  select.value = role;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await tick(2);
  const sends: FormData[] = [];
  const deliver = await beginEnhanced(form, { onSend: (body) => sends.push(body) });
  await tick(2);
  return { select, deliver, submits, sends };
}

const answer = (message: { type: 'error' | 'success'; text: string }, status: 200 | 500) => ({
  type: status === 200 ? ('success' as const) : ('failure' as const),
  status,
  data: { form: { id: updateFormId, valid: true, posted: true, errors: {}, data: { _kind: 'updateOrgMember', userId: 'bo', role: 'ADMIN' }, message } },
});
let updateFormId = '';

describe('Organization members: the role select shows the confirmed role (portal#3329)', () => {
  const mountWithId = async () => {
    updateFormId = (await superValidate(zod4(updateOrgMemberSchema), { errors: false })).id;
    return mountPage();
  };

  it('one change sends once with the user and picked role; while pending the select is disabled, shows the stored role and says what is saving', async () => {
    const { target } = await mountWithId();
    const { select, submits, sends } = await pick(target, 'ADMIN');
    expect(select.disabled).toBe(true);
    expect(select.value).toBe('READER');
    expect(target.textContent).toContain('Saving ADMIN…');
    expect(submits).toHaveLength(1);
    expect(sends).toHaveLength(1);
    expect(sends[0].getAll('userId')).toEqual(['bo']);
    expect(sends[0].getAll('role')).toEqual(['ADMIN']);
  });

  it('success: shows the message, then the newly confirmed role once the data reloads, with no further request', async () => {
    const { target, reload } = await mountWithId();
    const { select, deliver, submits } = await pick(target, 'ADMIN');
    await deliver(answer({ type: 'success', text: 'Member updated.' }, 200));
    await tick(3);
    expect(target.textContent).toContain('Member updated.');
    expect(target.textContent).not.toContain('Saving');
    await reload('ADMIN');
    expect(boSelect(target).value).toBe('ADMIN');
    expect(select.disabled).toBe(false);
    expect(submits).toHaveLength(1);
  });

  it.each([
    'An organization admin cannot change an owner.',
    'The organization needs at least one owner.',
    'Member not found.',
  ])('refusal "%s": keeps the error, restores the stored role, re-enables, sends once', async (text) => {
    const { target } = await mountWithId();
    const { select, deliver, submits, sends } = await pick(target, 'ADMIN');
    await deliver(answer({ type: 'error', text }, 500));
    await tick(3);
    expect(target.textContent).toContain(text);
    expect(select.value).toBe('READER');
    expect(select.disabled).toBe(false);
    expect(submits).toHaveLength(1);
    expect(sends).toHaveLength(1);
  });

  it('a refusal after a success restores the role the success confirmed, not the page-load role', async () => {
    const { target, reload } = await mountWithId();
    const first = await pick(target, 'ADMIN');
    await first.deliver(answer({ type: 'success', text: 'Member updated.' }, 200));
    await reload('ADMIN');
    const second = await pick(target, 'CONTRIBUTOR');
    expect(second.sends[0].getAll('role')).toEqual(['CONTRIBUTOR']);
    await second.deliver(answer({ type: 'error', text: 'Refused.' }, 500));
    await tick(3);
    expect(boSelect(target).value).toBe('ADMIN');
  });
});
