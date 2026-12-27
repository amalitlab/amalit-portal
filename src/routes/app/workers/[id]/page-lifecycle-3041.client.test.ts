/** amalit-portal#3041: the lifecycle control on the worker page, with the visibility of the leave-alone control beside it. */
import { afterEach, expect, it } from 'vitest';
import { mountComponent } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { updateSignatureSchema } from './schema';

const base = {
  id: 'w1', appId: 'app-1', agentId: 'agent-1', name: 'Wren', slug: 'wren', urn: 'hrn:worker:example.test:team:wren',
  portalUrl: 'https://example.test/app/workers/w1', role: 'engineer', appUrn: 'hrn:app:example.test:team', appName: 'Team', ownerName: 'owner-atom',
  createdAt: '2026-10-30T00:00:00Z', retiredAt: null, hasLiveSession: false, app: null, prompt: null,
  agent: { id: 'agent-1', name: 'Role Agent', urn: 'hrn:agent:example.test:role', lifecycle: 'LONG_LIVED' },
  leaveAlone: false, lifecycleOverride: null,
};
let cleanup: (() => void) | undefined;
afterEach(() => { cleanup?.(); });
const mount = async (worker: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  const signatureForm = await superValidate({}, zod4(updateSignatureSchema), { errors: false });
  const m = mountComponent(Page as never, { data: { worker, initialTab: 'profile', signatureForm, leaveAloneByHandle: null, ...extra } } as never);
  cleanup = m.unmount;
  return m.target;
};
const buttonTexts = (root: HTMLElement) => [...root.querySelectorAll('button')].map((b) => b.textContent!.trim());

it('shows the lifecycle, from the Agent, with Change… to an App manager', async () => {
  const root = await mount(base, { canManageWorkerApp: true });
  expect(root.textContent).toContain('Lifecycle');
  expect(root.textContent).toMatch(/Long-lived, from its Agent/);
  expect(buttonTexts(root)).toContain('Change…');
});

it('shows an override as the worker own, with Clear', async () => {
  const root = await mount({ ...base, lifecycleOverride: 'SHORT_LIVED' }, { canManageWorkerApp: true });
  expect(root.textContent).toMatch(/Short-lived, set on this worker/);
  expect(buttonTexts(root)).toContain('Clear');
});

it('shows a non-manager the state and no lifecycle buttons', async () => {
  const root = await mount({ ...base, lifecycleOverride: 'SHORT_LIVED' }, { canManageWorkerApp: false });
  expect(root.textContent).toMatch(/Short-lived, set on this worker/);
  expect(buttonTexts(root)).not.toContain('Change…');
  expect(buttonTexts(root)).not.toContain('Clear');
});

it('shows nothing where the working state is withheld, which is not "follows its Agent"', async () => {
  const root = await mount({ ...base, leaveAlone: null, lifecycleOverride: null }, { canManageWorkerApp: false });
  expect(root.textContent).not.toContain('Lifecycle');
  expect(root.textContent).not.toMatch(/from its Agent/);
});

it('offers no buttons while impersonating', async () => {
  const root = await mount(base, { canManageWorkerApp: true, impersonation: { userId: 'u1' } });
  expect(root.textContent).toContain('Lifecycle');
  expect(buttonTexts(root)).not.toContain('Change…');
});
