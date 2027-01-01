/**
 * portal#3310 (LOCAL P2): the pages mount the link advice their action returned. The action tests drive the server side
 * and the component test the markup; this pins the wiring between them, page by page.
 * The merge pages are mounted with a merge result that carries advice; the other four pages are too heavy to mount here
 * and are pinned by the one mount each must contain.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import MergeMemory from './commands/merge-memory/+page.svelte';
import MergeNode from './commands/merge-node/+page.svelte';
import { mergeMemorySchema } from './commands/merge-memory/schema';
import { mergeNodeSchema } from './commands/merge-node/schema';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

const EDGE = 'ama:edge:acme.com:kb:notes:existing';
const advice = [{ code: 'edge.create.reverse-exists', text: 'Opposite link exists (page pin).', remedy: 'Keep one direction.', edgeUrn: EDGE }];

async function mountWith(Page: unknown, schema: unknown, prefill: Record<string, unknown>, result: unknown, reverseLinks?: unknown) {
  const form = await superValidate(zod4(schema as never), { errors: false });
  const props = reactiveProps<Record<string, unknown>>({ data: { prefill, form }, form: { form, result, ...(reverseLinks ? { reverseLinks } : {}) } });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  return m;
}

describe('the merge pages show the advice beside the merge result', () => {
  it('merge-node', async () => {
    const m = await mountWith(MergeNode, mergeNodeSchema, { source: '', target: '', include: [], deleteSource: false }, { id: 'n1', memoryId: 'm1', name: 'Intro', loc: 'docs:intro' }, advice);
    expect(m.target.textContent).toContain('Opposite link exists (page pin).');
    expect(m.target.innerHTML).toContain(EDGE);
  });
  it('merge-memory', async () => {
    const m = await mountWith(MergeMemory, mergeMemorySchema, { source: '', target: '', include: [], deleteSourceMem: false }, { id: 'm1', name: 'Docs', urn: 'hrn:mem:acme.com:docs' }, advice);
    expect(m.target.textContent).toContain('Opposite link exists (page pin).');
  });
  it('a merge with no advice shows none, and the notice is not inside the green result card or a second live region', async () => {
    const m = await mountWith(MergeNode, mergeNodeSchema, { source: '', target: '', include: [], deleteSource: false }, { id: 'n1', memoryId: 'm1', name: 'Intro', loc: 'docs:intro' });
    expect(m.target.textContent).not.toContain('Opposite link exists');
    const withAdvice = await mountWith(MergeNode, mergeNodeSchema, { source: '', target: '', include: [], deleteSource: false }, { id: 'n1', memoryId: 'm1', name: 'Intro', loc: 'docs:intro' }, advice);
    const notice = withAdvice.target.querySelector('[data-testid="reverse-link-warnings"]');
    expect(notice).not.toBeNull();
    expect(notice!.closest('section')).toBeNull();
    expect(notice!.parentElement!.parentElement?.closest('[role="status"]')).toBeNull();
  });
  it('the heading does not say Saved on a merge', async () => {
    const m = await mountWith(MergeNode, mergeNodeSchema, { source: '', target: '', include: [], deleteSource: false }, { id: 'n1', memoryId: 'm1', name: 'Intro', loc: 'docs:intro' }, advice);
    expect(m.target.querySelector('[data-testid="reverse-link-warnings"]')!.textContent).not.toMatch(/^Saved/);
  });
});

describe('the other pages mount the advice their action returns', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const pages: Array<[string, string, RegExp]> = [
    ['node editor', './memories/[id]/nodes/[nodeId]/+page.svelte', /<ReverseLinkWarnings advice=\{[^}]*\$edgesMessage[^}]*reverseLinks/],
    ['edge detail', './memories/[id]/nodes/[nodeId]/edges/[edgeId]/+page.svelte', /<ReverseLinkWarnings advice=\{[^}]*\$message[^}]*reverseLinks/],
    ['flow page (drawn connection)', './memories/[id]/nodes/[nodeId]/flow/+page.svelte', /<ReverseLinkWarnings advice=\{createdReverseLinks\} overlay \/>/],
    ['flow page (panel rename)', './memories/[id]/nodes/[nodeId]/flow/+page.svelte', /reverseLinks=\{panelReverseLinks\}/],
    ['conversations (added rule)', './agents/[id]/conversations/+page.svelte', /<ReverseLinkWarnings advice=\{addedReverseLinks\} overlay \/>/],
    ['conversations (panel rename)', './agents/[id]/conversations/+page.svelte', /reverseLinks=\{edgePanelReverseLinks\}/],
    ['flow edge panel', '../../lib/components/flow/FlowEdgePanel.svelte', /<ReverseLinkWarnings advice=\{saved \? reverseLinks : \[\]\}/],
    ['conversation edge panel', '../../lib/components/flow/ConversationEdgePanel.svelte', /<ReverseLinkWarnings advice=\{saved \? reverseLinks : \[\]\}/],
  ];
  // portal#3809: a drawn connection's notice overlays the canvas box instead of sitting above it, so the canvas does not move
  // when the advice arrives. The overlay is positioned against that box, which is therefore `relative`.
  for (const [name, path] of [['flow page', './memories/[id]/nodes/[nodeId]/flow/+page.svelte'], ['conversations', './agents/[id]/conversations/+page.svelte']] as const) {
    it(`${name}: the drawn-connection notice is an overlay inside the relative canvas box, not a block above it`, () => {
      const src = read(path);
      expect(src).toMatch(/class="relative [^"]*overflow-hidden[^"]*"\s*>\s*<ReverseLinkWarnings advice=\{\w+\} overlay \/>/);
      expect(src.match(/<ReverseLinkWarnings advice=\{(?:created|added)ReverseLinks\}/g)).toHaveLength(1);
    });
  }
  for (const [name, path, mount] of pages) {
    it(`${name} mounts the notice from the action's reverseLinks`, () => {
      expect(read(path)).toMatch(mount);
    });
  }
});
