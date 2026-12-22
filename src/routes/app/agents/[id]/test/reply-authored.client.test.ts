import { afterEach, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { AUTHORED_MARKDOWN, inertProblems, renderedBody } from '$lib/test/authoredHtml';
import Page from './+page.svelte';

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });

it('an agent reply in the tester is authored text, rendered inert', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({
    ok: true,
    json: async () => ({ reply: AUTHORED_MARKDOWN, routeTrace: { conversationLoc: null, stageLoc: null, personaName: null }, assertion: null }),
  })));
  const data = {
    agent: { id: 'agent-1', name: 'Tester Agent', urn: 'hrn:agent:hadronmemory.com:a', organizationId: 'o1', systemMemoryId: null },
    org: null, llmProviderConfigured: true,
    llm: { status: 'configured', name: 'default', ownerType: 'AGENT', provider: 'anthropic', model: 'm' },
    fixtures: [], fixturesError: false,
    apps: [{ id: 'a1', name: 'Alpha', urn: 'hrn:app:hadronmemory.com:a1' }], appsError: false,
  };
  const m = mountComponent(Page, { data } as never);
  try {
    const box = m.target.querySelector<HTMLTextAreaElement>('textarea')!;
    box.value = 'hello';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    box.closest('form')!.requestSubmit();
    await tick(8);
    flushSync();
    const body = renderedBody(m.target);
    expect(inertProblems(body)).toEqual([]);
    expect(body.querySelector('a[href="https://example.com/page"]')).not.toBeNull();
  } finally { m.unmount(); }
});
