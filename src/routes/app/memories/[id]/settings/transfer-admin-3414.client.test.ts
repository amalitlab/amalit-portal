/**
 * #3414: the pre-fill of the transfer target for a restricted platform admin, in the browser lifecycle: after
 * switching the destination type (acceptance 7) and after a navigation to another memory. A server render cannot
 * reach the change handler or the reseed effect.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage, page } from '$lib/test/stubs/app-stores';
import { OWNER, settingsForms, settingsGraph } from './settings-page.fixture';

vi.mock('$app/environment', () => ({ browser: true, dev: false, building: false, version: 'test' }));

import Page from './+page.svelte';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const PAT = { ...OWNER, id: 'pat', handle: 'pat', roles: ['ADMIN'] };
const ORGS = [
  { id: 'beta', name: 'Beta', urn: 'hrn:org:beta', members: [{ id: 'm1', role: 'READER', user: { id: 'pat' } }] },
  { id: 'gamma', name: 'Gamma', urn: 'hrn:org:gamma', members: [] },
];

async function mountK(ref: string, grants: { source: string; role: string }[], user = PAT) {
  const graph = settingsGraph({ id: ref, organizationId: 'acme', userId: null });
  const forms = await settingsForms(graph, false, ref);
  const dataFor = (g: typeof graph, f: typeof forms) => ({
    graph: g, user, ownerUserId: null, owner: null, org: null, allOrgs: ORGS,
    transferCanDelete: true, transferGrants: grants, canWriteMemory: false, canManageMemory: false, ...f,
  });
  const props = reactiveProps<Record<string, unknown>>({ data: dataFor(graph, forms) as never, form: null as never });
  setStubPage(`http://localhost/app/memories/${ref}/settings`, { id: ref });
  page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick();
  return {
    navigateTo: async (next: string) => {
      const g2 = settingsGraph({ id: next, organizationId: 'acme', userId: null });
      const f2 = await settingsForms(g2, false, next);
      setStubPage(`http://localhost/app/memories/${next}/settings`, { id: next });
      props.data = dataFor(g2, f2) as never;
      page.update((p) => ({ ...p, data: props.data as Record<string, unknown> }));
      flushSync();
      await tick(3);
    },
  };
}

const ref = () => document.querySelector<HTMLInputElement>('#transfer-ref')!;
const platform = [{ source: 'PLATFORM_ROLE', role: 'ADMIN' }];

function switchKind(value: string) {
  const select = document.querySelector<HTMLSelectElement>('#transfer-kind')!;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

describe('#3414 the transfer target pre-fill, restricted platform admin', () => {
  it('starts empty and stays empty after switching to User account and back', async () => {
    await mountK('mem-1', platform);
    expect(ref().value).toBe('');
    switchKind('user');
    expect(ref().value).toBe('');
    switchKind('org');
    expect(ref().value).toBe('');
  });

  it('is empty again after a navigation to another memory', async () => {
    const { navigateTo } = await mountK('mem-1', platform);
    ref().value = 'hrn:org:gamma';
    ref().dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    await navigateTo('mem-2');
    expect(ref().value).toBe('');
  });

  it('control: a viewer who may move it in their own right still gets the pre-fill', async () => {
    await mountK('mem-1', [...platform, { source: 'PRINCIPAL_GRANT', role: 'memory.delete' }]);
    expect(ref().value).not.toBe('');
    switchKind('user');
    expect(ref().value).toBe('pat');
  });
});
