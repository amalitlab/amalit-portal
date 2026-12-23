// portal#3425: the REAL org members page as a platform admin who is not a member sees it (the page
// names the organization itself then), mounted in real Chromium by
// scripts/test-members-org-name-layout.mjs. Synthetic data: no server, no form is submitted.
import { mount, tick, type ComponentProps } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { setStubPage } from '../stubs/app-stores';
import Page from '../../../routes/app/orgs/[id]/members/+page.svelte';
import {
  addOrgMemberSchema, impersonateMemberSchema, inviteMemberSchema, leaveOrgSchema,
  removeOrgMemberSchema, updateOrgMemberSchema,
} from '../../../routes/app/orgs/[id]/members/schema';

/** No break point a browser could wrap at. */
export const LONG_ORG_NAME = 'Acme' + 'Q'.repeat(60);

export async function mountMembersPage(target: HTMLElement) {
  setStubPage('https://example.test/app/orgs/org-1/members', { id: 'org-1' });
  const options = { errors: false } as const;
  const data = {
    org: {
      id: 'org-1', name: LONG_ORG_NAME, urn: 'ama:org:example.com',
      members: [{ id: 'm1', role: 'OWNER', user: { id: 'u1', name: 'Olga', handle: 'olga', email: null, githubUsername: null, avatarUrl: null } }],
    },
    platformAdminOrgId: 'org-1', currentUserId: 'me', isImpersonating: false, isPlatformAdmin: true, users: [],
    addForm: await superValidate(zod4(addOrgMemberSchema), options),
    updateForm: await superValidate(zod4(updateOrgMemberSchema), options),
    removeForm: await superValidate(zod4(removeOrgMemberSchema), options),
    leaveForm: await superValidate(zod4(leaveOrgSchema), options),
    impersonateForm: await superValidate(zod4(impersonateMemberSchema), options),
    inviteForm: await superValidate(zod4(inviteMemberSchema), options),
  };
  mount(Page, { target, props: { data, form: null } as unknown as ComponentProps<typeof Page> });
  await tick();
}
