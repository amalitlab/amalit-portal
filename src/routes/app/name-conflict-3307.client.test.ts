/**
 * portal#3307: hadron-server#2822 answers a taken name, and a repeated subscribe, with a coded
 * `CONFLICT`. Each of the four forms turns it into its own copy, in an alert region that is
 * mounted before it speaks. Each case runs the real action against a stubbed `CONFLICT` and
 * hands its result to the real page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { pageProps } from '$lib/test/pageProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { actionResultOf, resetKitAppliedResults, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { actions as createOrgActions } from './orgs/new/+page.server';
import CreateOrgPage from './orgs/new/+page.svelte';
import { createOrganizationSchema } from './orgs/new/schema';
import { actions as orgActions } from './orgs/[id]/+page.server';
import OrgPage from './orgs/[id]/+page.svelte';
import { orgProfileSchema } from './orgs/[id]/schema';
import { actions as accountActions } from './account/+page.server';
import AccountPage from './account/+page.svelte';
import { accountProfileSchema } from './account/schema';
import { actions as subscriptionActions } from './memories/[id]/subscriptions/+page.server';
import SubscriptionsPage from './memories/[id]/subscriptions/+page.svelte';
import { memorySubscriptionSchema, memoryUnsubscribeSchema } from './memories/[id]/subscriptions/schema';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

let mounted: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => { request.mockReset(); });
afterEach(() => { mounted?.unmount(); mounted = undefined; resetKitAppliedResults(); });

const refusal = (code: string, message: string) =>
  new ClientError({ errors: [{ message, extensions: { code } }], status: 200 } as never, { query: 'mutation' });

type ActionResult = { status?: number; data?: { form: { message?: { type: string; text: string } } } };

async function run(action: unknown, fields: Record<string, string | undefined>): Promise<ActionResult> {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) body.set(key, value);
  return (action as (event: unknown) => Promise<ActionResult>)({
    params: { id: 'x1' },
    locals: { token: 't' },
    request: { formData: async () => body },
  });
}

async function mount(Page: unknown, props: ReturnType<typeof pageProps>) {
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  return mounted.target;
}

/** Account and org profile keep their form behind an Edit button. */
async function openEditor(root: HTMLElement) {
  const edit = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit');
  edit?.click();
  await tick();
}

const alerts = (root: HTMLElement) => [...root.querySelectorAll('[role="alert"]')];
const speaking = (root: HTMLElement) => alerts(root).filter((r) => r.textContent?.trim());

const forms = [
  {
    name: 'create organization',
    formSelector: 'form',
    action: createOrgActions.default,
    fields: { name: 'Acme Corp', urn: 'acme' },
    serverText: 'The name "acme" is already taken.',
    copy: 'The name “acme” is already taken. Choose a different URN.',
    status: 409,
    Page: CreateOrgPage,
    data: async () => ({ prefillUrn: '', form: await superValidate({ name: 'Acme Corp', urn: 'acme' }, zod4(createOrganizationSchema), { errors: false }) }),
  },
  {
    name: 'update organization',
    formSelector: 'form[action="?/update"]',
    action: orgActions.update,
    fields: { name: 'Acme', urn: 'taken' },
    serverText: 'The name "taken" is already taken.',
    copy: 'The name “taken” is already taken. Choose a different URN.',
    status: 409,
    Page: OrgPage,
    data: async () => ({
      org: { id: 'o1', name: 'Acme', urn: 'hrn:org:acme', members: [{ role: 'OWNER', user: { id: 'u1' } }], createdAt: '2026-01-01T00:00:00Z' },
      currentUserId: 'u1',
      signing: { kind: 'hidden' },
      form: await superValidate({ name: 'Acme', urn: 'acme' }, zod4(orgProfileSchema), { errors: false }),
    }),
  },
  {
    name: 'account handle',
    formSelector: 'form[action="?/update"]',
    action: accountActions.update,
    fields: { name: 'Ada', handle: 'taken', email: 'ada@example.com' },
    serverText: 'The name "taken" is already taken.',
    copy: 'The name “taken” is already taken. Choose a different handle.',
    status: 409,
    Page: AccountPage,
    data: async () => ({
      user: { id: 'u1', name: 'Ada', handle: 'ada', email: 'ada@example.com', githubUsername: null, avatarUrl: null, roles: [] },
      passkeysUrl: Promise.resolve(null),
      form: await superValidate({ name: 'Ada', handle: 'ada', email: 'ada@example.com' }, zod4(accountProfileSchema), { errors: false }),
    }),
  },
  {
    name: 'subscribe',
    formSelector: 'form[action="?/subscribe"]',
    action: subscriptionActions.subscribe,
    fields: { _kind: 'subscribeMemory', orgId: 'org-2', role: 'READER' },
    serverText: 'Already subscribed.',
    copy: 'That organization is already subscribed to this memory.',
    status: 400,
    Page: SubscriptionsPage,
    data: async () => ({
      graph: { name: 'Public memory', class: 'user', subscriptions: [] },
      targets: [{ id: 'org-2', name: 'Beta', urn: 'hrn:org:beta.com' }],
      form: await superValidate({ orgId: 'org-2', role: 'READER' }, zod4(memorySubscriptionSchema), { errors: false }),
      unsubscribeForm: await superValidate({ orgId: '' }, zod4(memoryUnsubscribeSchema), { errors: false }),
    }),
  },
];

describe.each(forms)('#3307 $name: CONFLICT', ({ action, fields, serverText, copy, status, Page, data, formSelector }) => {
  it('answers its own copy', async () => {
    request.mockRejectedValueOnce(refusal('CONFLICT', serverText));
    const result = await run(action, fields);
    expect(result.status).toBe(status);
    expect(result.data!.form.message).toEqual({ type: 'error', text: copy });
  });

  it('leaves an unknown code generic', async () => {
    request.mockRejectedValueOnce(refusal('SOMETHING_ELSE', serverText));
    const result = await run(action, fields);
    expect(result.data!.form.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });

  it('speaks it in the alert region that was already there, empty, before the submit', async () => {
    setStubPage('http://localhost/app', { id: 'x1' });
    const props = pageProps(await data());
    const root = await mount(Page, props);
    await openEditor(root);
    const form = root.querySelector<HTMLFormElement>(formSelector)!;
    const idle = alerts(form);
    expect(idle.length).toBeGreaterThan(0);
    expect(speaking(root)).toEqual([]);

    request.mockRejectedValueOnce(refusal('CONFLICT', serverText));
    const result = await run(action, fields);
    const sent = await submitEnhancedWithResult(form, actionResultOf(result as Record<string, unknown>));
    props.form = result.data;
    await tick();
    expect(sent.cancelled).toBe(false);

    const [region, ...others] = speaking(root);
    expect(others).toEqual([]);
    expect(idle).toContain(region);
    expect(region.isConnected).toBe(true);
    expect(region.textContent?.trim()).toBe(copy);
  });
});

describe('#3307 update organization without a URN change request', () => {
  it('does not claim a name is taken when no URN was sent', async () => {
    request.mockRejectedValueOnce(refusal('CONFLICT', 'Cannot change this right now.'));
    const result = await run(orgActions.update, { name: 'Acme', urn: '' });
    expect(result.data!.form.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });
});

describe('#3307 account update without a handle', () => {
  it('does not claim a handle is taken when none was sent', async () => {
    request.mockRejectedValueOnce(refusal('CONFLICT', 'Cannot change this right now.'));
    const result = await run(accountActions.update, { name: 'Ada', handle: '', email: 'ada@example.com' });
    expect(result.data!.form.message).toEqual({ type: 'error', text: 'Something went wrong on our side.' });
  });
});
