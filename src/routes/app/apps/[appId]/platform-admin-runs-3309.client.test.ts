/**
 * #3309 (hadron-server#1734): on an App a person owns, a platform admin who reaches it by the role alone manages it
 * and reads nothing in it, so the page shows no Runs tab for them. The owner, a member and an admin of an
 * organization's App keep it. The page reads the server's answers (ownerUserId, selfJoin, viewerManages).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { navigationGuards, resetNavigationCalls, resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { postTeamChatMessageSchema } from '$lib/forms/team-chat-message-schema';
import Page from './+page.svelte';
import { everyTabRead } from './app-page.fixture';
import {
  addAgentSchema, addAppMemberSchema, appSettingsSchema, castWorkerSchema, createAppKeySchema,
  deleteAppSchema, ensureAppMemberSchema, releaseWorkerSchema, removeAppAgentSchema,
  removeAppMemberSchema, retireWorkerSchema, revokeAppKeySchema, grantAppKeyScopeSchema, revokeAppKeyScopeSchema, updateAppAgentToolsSchema,
} from './schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
  resetNavigationCalls();
  resetNavigationGuards();
  window.history.replaceState({}, '', '/');
});

const forms = (schemas: Parameters<typeof zod4>[0][]) =>
  Promise.all(schemas.map((schema) => superValidate(zod4(schema), { errors: false })));

const reader = { id: 'u2', handle: 'rae', githubUsername: 'rae', name: 'Rae Reader', avatarUrl: null, email: null };
const agentOne = { id: 'ag1', urn: 'ama:agent:acme.com:scribe', name: 'Scribe', personaRole: 'writer' };
const agentTwo = { id: 'ag2', urn: 'ama:agent:acme.com:critic', name: 'Critic', personaRole: 'reviewer' };

/** The last mount's props, reactive, so a test can replay a navigation that reuses the page. */
let lastProps: Record<string, unknown> = {};

async function mountTab(tab: string, over: { app?: Record<string, unknown>; data?: Record<string, unknown>; form?: unknown; url?: string } = {}) {
  setStubPage(over.url ?? `https://example.test/app/apps/a1?tab=${tab}`, { appId: 'a1' });
  window.history.replaceState({}, '', `/app/apps/a1?tab=${tab}`);
  const [appSettingsForm, addAgentForm, createKeyForm, removeAgentForm, updateAgentToolsForm,
    revokeKeyForm, grantKeyScopeForm, revokeKeyScopeForm, deleteAppForm, castWorkerForm, retireWorkerForm,
    releaseWorkerForm, postTeamChatMessageForm, addMemberForm, ensureMemberForm, removeMemberForm] = await forms([
    appSettingsSchema, addAgentSchema, createAppKeySchema, removeAppAgentSchema,
    updateAppAgentToolsSchema, revokeAppKeySchema, grantAppKeyScopeSchema, revokeAppKeyScopeSchema, deleteAppSchema, castWorkerSchema,
    retireWorkerSchema, releaseWorkerSchema, postTeamChatMessageSchema,
    addAppMemberSchema, ensureAppMemberSchema, removeAppMemberSchema,
  ] as never);
  const data = {
    // portal#2240: every tab already read, as before the first-screen load.
    ...everyTabRead(),
    app: {
      id: 'a1', urn: 'ama:app:acme.com:team', name: 'Team', appType: 'WORKSTATION', role: 'OWNER',
      surfaces: [], agentId: 'ag1', availableMemberRoles: ['reader'], agent: { ...agentOne, installationPolicy: { memberRoles: ['reader'], maxMembers: 'unlimited' } },
      agents: [agentOne, agentTwo], memberCount: 1,
      createUserPermission: 'DENY', identifyUserMethod: 'USER_ID', sessionTimeoutSeconds: 3600, anonymousTtlDays: 14,
      createdAt: '2026-01-01T00:00:00.000Z',
      ...over.app,
    },
    org: null, availableAgents: [agentOne, { id: 'ag3', urn: 'ama:agent:acme.com:extra', name: 'Extra' }],
    staff: [], staffError: false, members: [{ appId: 'a1', userId: 'u2', role: 'reader', user: reader }],
    teamChatMessages: [], teamChatTotal: 0, teamChatError: false, teamFilter: { kind: 'none' }, teamFilterInvalid: false, teamChatRefusal: null,
    appChats: [{ key: 'chats:team', label: 'Team chat' }], chatsError: false,
    selectedChatKey: 'chats:team', initialTab: tab, initialChatFullView: false,
    chatConfigs: [], appConfigs: [], worklog: [], worklogTotal: 0, worklogError: false,
    currentUserId: 'u1', user: { id: 'u1' }, bootPointerAppKey: 'a1',
    appSettingsForm, addAgentForm, createKeyForm, removeAgentForm, updateAgentToolsForm,
    revokeKeyForm, grantKeyScopeForm, revokeKeyScopeForm, deleteAppForm, castWorkerForm, retireWorkerForm, releaseWorkerForm,
    postTeamChatMessageForm, addMemberForm, ensureMemberForm, removeMemberForm,
    ...over.data,
  };
  lastProps = reactiveProps<Record<string, unknown>>({ data, form: over.form ?? null });
  const m = mountComponent(Page as never, lastProps as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

const tabIds = (target: HTMLElement) => [...target.querySelectorAll('[role="tab"]')].map((t) => t.id);
const ADMIN = { id: 'pat', roles: ['ADMIN'] };
const personApp = { organizationId: null, ownerUserId: 'owner-u', selfJoin: { state: 'CLOSED' } };
const as = (user: Record<string, unknown>, app: Record<string, unknown>) => ({
  app, data: { user, currentUserId: user.id as string, viewerManages: { kind: 'known', manages: true } },
});

describe('#3309 the Runs tab on an App a person owns', () => {
  it('is not offered to a platform admin who manages it by the role alone', async () => {
    const o = as(ADMIN, personApp);
    expect(tabIds(await mountTab('events', o))).not.toContain('tab-runs');
  });

  it('is not reachable by ?tab=runs for that admin: the page lands on a tab that exists', async () => {
    const o = as(ADMIN, personApp);
    const target = await mountTab('runs', o);
    expect(target.querySelector('#panel-runs')).toBeNull();
    const first = target.querySelector('[role="tab"]')!.id;
    expect(target.querySelector('[role="tab"][aria-selected="true"]')?.id).toBe(first);
    expect(target.querySelector('[role="tabpanel"]')?.id).toBe(first.replace('tab-', 'panel-'));
    expect(target.querySelector('[id^="runs-"], a[href*="/runs"]')).toBeNull();
  });

  // QA at 262e5b2f, in a real browser: the tab was gone from the strip but ?tab=runs still rendered the panel, because the
  // navigation that names the tab (afterNavigate, type enter) sets it from the URL after the first render, unchecked.
  it('renders no Runs panel when a navigation names the tab after the first render', async () => {
    const o = as(ADMIN, { ...personApp, selfJoin: null });
    const target = await mountTab('events', o);
    window.history.replaceState({}, '', '/app/apps/a1?tab=runs');
    const after = navigationGuards.filter((g) => g.fn === 'afterNavigate').map((g) => g.callback as (nav: { type: string }) => void);
    expect(after.length).toBeGreaterThan(0);
    for (const cb of after) cb({ type: 'enter' });
    await tick(3);
    expect(target.querySelector('#panel-runs')).toBeNull();
    expect(target.querySelector('[role="tab"][aria-selected="true"]')?.id).not.toBe('tab-runs');
    expect(target.querySelector('[role="tabpanel"]')).not.toBeNull();
  });

  it('the same navigation does show the Runs panel to the owner', async () => {
    const o = as({ id: 'owner-u', roles: ['ADMIN'] }, personApp);
    const target = await mountTab('events', o);
    window.history.replaceState({}, '', '/app/apps/a1?tab=runs');
    for (const g of navigationGuards.filter((x) => x.fn === 'afterNavigate')) (g.callback as (nav: { type: string }) => void)({ type: 'enter' });
    await tick(3);
    expect(target.querySelector('#panel-runs')).not.toBeNull();
  });

  it('is kept for the App owner', async () => {
    const o = as({ id: 'owner-u', roles: ['ADMIN'] }, personApp);
    expect(tabIds(await mountTab('events', o))).toContain('tab-runs');
  });

  it('is hidden when the server withholds selfJoin (the shape the real server answers a role-only admin)', async () => {
    const noJoin = as(ADMIN, { ...personApp, selfJoin: null });
    expect(tabIds(await mountTab('events', noJoin))).not.toContain('tab-runs');
  });

  it('is kept when the server says nothing about managing', async () => {
    const unknown = as(ADMIN, personApp);
    unknown.data.viewerManages = { kind: 'unknown' } as never;
    expect(tabIds(await mountTab('events', unknown))).toContain('tab-runs');
  });

  it('is kept for an admin who is also a member of it', async () => {
    const o = as(ADMIN, { ...personApp, selfJoin: { state: 'MEMBER' } });
    expect(tabIds(await mountTab('events', o))).toContain('tab-runs');
  });

  it('is kept for an admin on an organization\'s App', async () => {
    const o = as(ADMIN, { organizationId: 'org-1', ownerUserId: null, selfJoin: { state: 'CLOSED' } });
    expect(tabIds(await mountTab('events', o))).toContain('tab-runs');
  });

  it('is kept for a person who is not a platform admin', async () => {
    const o = as({ id: 'u9', roles: [] }, personApp);
    o.data.viewerManages = { kind: 'known', manages: false };
    expect(tabIds(await mountTab('events', o))).toContain('tab-runs');
  });
});
