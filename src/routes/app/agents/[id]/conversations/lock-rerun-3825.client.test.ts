/**
 * portal#3825 — a write invalidates the page's load, which hands the page a new `data.agent` object. The editor-lock
 * effect used to read that object, so every write released the lock and took it again in the same tick. At 390 px that
 * moved the canvas up 16 px (the toolbar's "Editing" badge dropping out of its own wrapped line), and when the release
 * answered after the acquire the lock was gone while the page stayed open.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import Page from './+page.svelte';
import { addConversationSchema, addEdgeSchema } from './schema';

let m: Mounted<Record<string, unknown>> | undefined;
let calls: string[];

beforeEach(() => {
  calls = [];
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes('/api/agent-chat/revisions')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { action: string; agentId: string };
      if (body.action === 'lock' || body.action === 'unlock') calls.push(`${body.action}:${body.agentId}`);
      return new Response(JSON.stringify({ locked: true, expiresAt: '2099-01-01T00:00:00Z', revisions: [] }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); m?.unmount(); m = undefined; });

async function pageData(agentId: string) {
  return {
    agent: { id: agentId, name: 'Agent', urn: `hrn:agent:acme.com:${agentId}` },
    org: { id: 'org-1', name: 'Acme', urn: 'hrn:org:acme.com' },
    systemMemoryId: 'mem-1', prompts: [], systemNodes: [],
    addConversationForm: await superValidate({ systemMemoryId: 'mem-1', name: '' }, zod4(addConversationSchema), { errors: false }),
    addEdgeForm: await superValidate(zod4(addEdgeSchema), { errors: false }),
    addStageForms: {}, promptForms: {}, edgeForms: {}, stageExtractionForms: {}, conversationGoalForms: {}, conversationStartForms: {},
  };
}

it('a reloaded page (a new agent object, the same agent) neither releases nor takes the lock again', async () => {
  const props = reactiveProps({ data: await pageData('ag-1'), form: null } as Record<string, unknown>);
  m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(3);
  expect(calls).toEqual(['lock:ag-1']);
  // What invalidateAll hands the page after a drawn connection: the same agent, as a new object.
  props.data = await pageData('ag-1');
  await tick(3);
  expect(calls).toEqual(['lock:ag-1']);
});

it('leaving the page releases the lock once', async () => {
  const props = reactiveProps({ data: await pageData('ag-1'), form: null } as Record<string, unknown>);
  m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(12); // the lock answered, so the page owns it and has something to release
  m.unmount();
  await tick(3);
  expect(calls).toEqual(['lock:ag-1', 'unlock:ag-1']);
});
