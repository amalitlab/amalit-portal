import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { graphBuiltFrom as built } from '$lib/test/fixtures/graph-built-from';
import MemoryBrowser from './MemoryBrowser.svelte';

// #3219: the memory layout keeps one MemoryBrowser mounted across memory
// navigation and invalidation, so `nodes` is replaced under a live graph.
// TopicGraph builds its datasets once, in onMount, so what a mount was built
// from is what the canvas shows: the probe records that per mount.
vi.mock('$lib/components/TopicGraph.svelte', async () => ({
  default: (await import('$lib/test/fixtures/graph-built-from-probe.svelte')).default,
}));

let m: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => {
  window.localStorage.clear();
  built.length = 0;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rows: [], unavailable: [], omitted: [] }))));
});
afterEach(() => {
  m?.unmount();
  m = undefined;
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

const node = (id: string) => ({
  id,
  memoryId: 'mem',
  memory: null,
  urn: `hrn:node:example.com:mem:${id}`,
  loc: id,
  name: `Node ${id}`,
  nodeType: 'info',
  tags: [],
  seq: null,
  isRunnable: false,
  outgoingEdges: [],
  description: null,
});

const lastBuilt = () => built.at(-1) ?? [];

describe('graph canvas follows the loaded nodes (#3219)', () => {
  it('rebuilds from a different set of the same size', async () => {
    const props = reactiveProps<Record<string, unknown>>({
      nodes: [node('a1'), node('a2')],
      forcedView: 'graph',
      basePath: '/app/memories/mem',
    });
    m = mountComponent(MemoryBrowser as never, props as never) as Mounted<Record<string, unknown>>;
    await tick(5);
    await vi.waitFor(() => expect(lastBuilt()).toContain('a1'));

    props.nodes = [node('b1'), node('b2')];
    await tick(5);

    await vi.waitFor(() => expect(lastBuilt()).toEqual(expect.arrayContaining(['b1', 'b2'])));
    expect(lastBuilt()).not.toContain('a1');
  });

  it('does not rebuild when the same nodes are reloaded', async () => {
    const props = reactiveProps<Record<string, unknown>>({
      nodes: [node('a1'), node('a2')],
      forcedView: 'graph',
      basePath: '/app/memories/mem',
    });
    m = mountComponent(MemoryBrowser as never, props as never) as Mounted<Record<string, unknown>>;
    await tick(5);
    await vi.waitFor(() => expect(built.length).toBeGreaterThan(0));
    const before = built.length;

    props.nodes = [node('a2'), node('a1')];
    await tick(5);

    expect(built.length).toBe(before);
  });
});
