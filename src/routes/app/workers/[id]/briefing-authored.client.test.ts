import { beforeEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import { updateSignatureSchema } from './schema';
import Page from './+page.svelte';

beforeEach(() => {
  resetNavigationGuards();
  setStubPage('http://localhost/app/workers/w-a?tab=briefing', { id: 'w-a' });
});

it('a worker briefing is authored text, rendered inert', async () => {
  const data = {
    worker: {
      hasLiveSession: false, id: 'w-a', appId: 'app-1', agentId: 'agent-1', name: 'Ada', slug: 'ada',
      urn: 'hrn:worker:hadronmemory.com:team:w-a', role: 'engineer', prompt: AUTHORED_MARKDOWN, memoryId: null,
      retiredAt: null, heldByUserId: null, heldAt: null, createdAt: '1789430400000',
      agent: { id: 'agent-1', name: 'Engineer', urn: 'hrn:agent:x:engineer' },
      app: { id: 'app-1', name: 'Team', urn: 'hrn:app:x:team', organizationId: 'org-1' },
    },
    signatureForm: await superValidate({}, zod4(updateSignatureSchema), { errors: false }),
    initialTab: 'briefing', initialView: 'rendered', workerSessions: [], sessionsTruncated: false, worklog: [], worklogTotal: 0,
  };
  const m = mountComponent(Page, { data, form: null } as never);
  try {
    flushSync();
    await tick();
    const body = renderedBody(m.target);
    expect(inertProblems(body)).toEqual([]);
    expect(body.textContent).toContain('covering text');
    expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
  } finally { m.unmount(); }
});
