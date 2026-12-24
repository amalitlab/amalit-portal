/**
 * portal#3624 (item 1 of #3539): every URN the portal builds uses `ama:`; `hrn:`, `urn:` and `ama:` all stay
 * accepted on input; a URN the portal received is never rewritten (`hrn:node:hadronmemory.com:specs:cor:urn:010:01`).
 *
 * One row per emission point of the issue. Rows that already existed before this change are named in the PR inventory
 * (`composeNodeUrn` emission and the resolver route's dual-prefix reads: ama-scheme-3577.test.ts and
 * ama-resolve-3577.server.test.ts). `personUrn` is pinned in roster-people.test.ts, so it has no row here.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { composeNodeUrn } from './compose-node-urn';
import { withReceivedScheme } from './scheme';
import Urn from '$lib/components/Urn.svelte';
import TaskSource from '$lib/components/agent-tasks/TaskSource.svelte';
import AgentInheritanceSettings from '$lib/components/AgentInheritanceSettings.svelte';
import AccessCheckPage from '../../routes/app/commands/access-check/+page.svelte';
import MergeMemoryPage from '../../routes/app/commands/merge-memory/+page.svelte';
import MergeNodePage from '../../routes/app/commands/merge-node/+page.svelte';
import { accessCheckSchema } from '../../routes/app/commands/access-check/schema';
import { mergeMemorySchema } from '../../routes/app/commands/merge-memory/schema';
import { mergeNodeSchema } from '../../routes/app/commands/merge-node/schema';
import { agentBaseSchema, agentIndexRefsSchema } from '../../routes/app/agents/[id]/inheritance-schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

async function mountPage(Page: unknown, schema: unknown) {
  setStubPage('https://example.test/app/commands/x', {});
  const f = await superValidate(zod4(schema as never), { errors: false });
  const m = mountComponent(Page as never, { data: { form: f, prefill: {} }, form: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  return m.target;
}

const placeholders = (root: HTMLElement) =>
  [...root.querySelectorAll('input, textarea')].map((e) => e.getAttribute('placeholder') ?? '').filter(Boolean);

describe('point 2: AgentInheritanceSettings index-reference placeholders', () => {
  it('shows ama:node: examples for the tasks and processes index', async () => {
    const m = mountComponent(AgentInheritanceSettings as never, {
      management: { canManage: true, refs: { extendsAgentId: null, tasksIndexRef: null, processesIndexRef: null }, tasksNode: null, processesNode: null, error: null },
      baseForm: await superValidate({ _kind: 'setAgentBase', operation: 'set', baseRef: '' }, zod4(agentBaseSchema), { id: 'agentBase', errors: false }),
      indexRefsForm: await superValidate({ _kind: 'setAgentIndexRefs', tasksOperation: 'keep', tasksIndexRef: '', processesOperation: 'keep', processesIndexRef: '' }, zod4(agentIndexRefsSchema), { id: 'agentIndexRefs', errors: false }),
      candidates: [],
      actionData: null,
    } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    expect(m.target.querySelector('input[name="tasksIndexRef"]')!.getAttribute('placeholder')).toBe('ama:node:example.com:system:tasks');
    expect(m.target.querySelector('input[name="processesIndexRef"]')!.getAttribute('placeholder')).toBe('ama:node:example.com:system:processes');
  });
});

describe('point 3: command-page placeholders show the v2 flat form, not the v1 `::` shape', () => {
  it('access-check: a memory URN', async () => {
    expect(placeholders(await mountPage(AccessCheckPage, accessCheckSchema))).toContain('ama:mem:<root>:<slug>');
  });
  it('merge-memory: source and target are memory URNs (or an id)', async () => {
    const p = placeholders(await mountPage(MergeMemoryPage, mergeMemorySchema));
    expect(p.filter((x) => x === 'ama:mem:<root>:<slug>  or a memory id')).toHaveLength(2);
  });
  it('merge-node: source and target are node URNs (or an id)', async () => {
    const p = placeholders(await mountPage(MergeNodePage, mergeNodeSchema));
    expect(p.filter((x) => x === 'ama:node:<root>:<memory>:<loc>  or a node id')).toHaveLength(2);
  });
  it('no placeholder on these pages names the v1 `::` grammar or the hrn: prefix', async () => {
    for (const [Page, schema] of [[AccessCheckPage, accessCheckSchema], [MergeMemoryPage, mergeMemorySchema], [MergeNodePage, mergeNodeSchema]] as const) {
      for (const p of placeholders(await mountPage(Page, schema))) expect(p).not.toMatch(/hrn:|::/);
    }
  });
});

describe('point 4: composeNodeUrn error message', () => {
  it('names ama: and keeps hrn: and urn: named (accepted forever)', () => {
    const compose = () => composeNodeUrn('ama:agent:acme.com:docs', 'a');
    expect(compose).toThrow("'ama:mem:'");
    expect(compose).toThrow("'hrn:mem:'");
    expect(compose).toThrow("'urn:memory:'");
  });
});

describe('point 5: the URN chip takes both prefixes and never rewrites what it received', () => {
  const show = async (source: string) => {
    const m = mountComponent(TaskSource as never, { source } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    return m.target;
  };
  it('a stored hrn: source is shown as hrn:, an ama: one as ama:', async () => {
    const stored = 'hrn:node:acme.com:docs:intro';
    const built = 'ama:node:acme.com:docs:intro';
    const a = await show(stored);
    const b = await show(built);
    expect(a.textContent).toContain(stored);
    expect(a.textContent).not.toContain(built);
    expect(b.textContent).toContain(built);
  });
});

describe('withReceivedScheme: the scheme a received URN came with', () => {
  it('puts back hrn: and urn:, leaves ama: and a bare value on ama:', () => {
    expect(withReceivedScheme('hrn:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('hrn:node:a.com:m:x');
    expect(withReceivedScheme('urn:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('urn:node:a.com:m:x');
    expect(withReceivedScheme('ama:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('ama:node:a.com:m:x');
    expect(withReceivedScheme('a.com:m', 'ama:mem:a.com:m')).toBe('ama:mem:a.com:m');
  });
  it('puts an uppercase scheme back as received (what the portal does today; not a ruled behaviour, see portal#3627)', () => {
    expect(withReceivedScheme('HRN:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('HRN:node:a.com:m:x');
    expect(withReceivedScheme('Urn:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('Urn:node:a.com:m:x');
    expect(withReceivedScheme('AMA:node:a.com:m:x', 'ama:node:a.com:m:x')).toBe('ama:node:a.com:m:x');
  });
  it('never builds a string the received one was not: a rewritten type word or v1 `::` keeps the canonical form', () => {
    expect(withReceivedScheme('urn:memory:a.com:docs', 'ama:mem:a.com:docs')).toBe('ama:mem:a.com:docs');
    expect(withReceivedScheme('hrn:node:a.com::m::x', 'ama:node:a.com:m:x')).toBe('ama:node:a.com:m:x');
  });
});

describe('the non-compact chip badge names the scheme shown (QA F1)', () => {
  const badge = async (value: string) => {
    const m = mountComponent(Urn as never, { value, compact: false } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    return m.target.querySelector('code')!.textContent!.replace(/\s+/g, '');
  };
  it('a received hrn: value shows an hrn: badge, an ama: value an ama: badge', async () => {
    expect(await badge('hrn:agenttask:acme.com:team:AT1')).toMatch(/^hrn:agenttask:/);
    expect(await badge('ama:agenttask:acme.com:team:AT1')).toMatch(/^ama:agenttask:/);
  });
  it('a bare value (no scheme) is qualified under ama: and never shows a received scheme', async () => {
    const m = mountComponent(Urn as never, { value: 'acme.com:docs:intro', type: 'node', compact: false } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick(2);
    expect(m.target.querySelector('code')!.textContent!.replace(/\s+/g, '')).toBe('ama:node:acme.com:docs:intro');
  });
});
