import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

let mounted: Mounted<Record<string, unknown>> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

const installation = {
  installationPolicy: { maxMembers: '7', memberRoles: ['reader'] },
  appCount: 2,
  ownerUserId: 'user-1', // portal#3491: the row is the owner's to see (the fixture's signed-in user)
  imports: [{
    parentAgentId: 'a', importedAgentId: 'helper', position: 1, required: true,
    importedAgent: { id: 'helper', urn: 'hrn:agent:ada:helper', name: 'Helper', description: null, personaRole: null },
  }],
};

async function show(extra: Record<string, unknown> = {}) {
  const data = await pageData('a', null, { ...installation, ...extra });
  mounted = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  await tick();
  const section = [...mounted.target.querySelectorAll('section')]
    .find((s) => s.querySelector(':scope > h2')?.textContent?.trim() === 'Installation');
  expect(section).toBeDefined();
  return section!;
}

describe('Agent installation after memory provisioning removal (#3245)', () => {
  it('renders the remaining installation details when the response has no provisioning field', async () => {
    const section = await show();
    expect(section.textContent).toContain('Max members');
    expect(section.textContent).toContain('7');
    expect(section.textContent).toContain('Usable in');
    expect(section.textContent).toContain('2 Apps');
    expect(section.querySelector('a[href="/app/agents/helper"]')?.textContent).toBe('Helper');
    expect(section.textContent).not.toContain('App memory');
  });

  it('does not render a provisioning row even if an older response still contains it', async () => {
    const section = await show({ memoryProvisioning: { appMemory: 'shared' } });
    expect(section.textContent).toContain('Max members');
    expect(section.textContent).not.toContain('App memory');
    expect(section.textContent).not.toContain('shared');
  });
});
