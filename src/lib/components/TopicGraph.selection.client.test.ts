import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { graphState } from './GraphState.svelte';
import type { GraphViewData, Topic } from '$lib/types';
import TopicGraph from './TopicGraph.svelte';

// #3178: vis-network needs a canvas, so it is faked down to the two things the
// selection path touches: the click handler TopicGraph registers, and the calls
// it makes on the network. Clicking is driven through that captured handler,
// the same entry a real canvas click takes.
const clickHandlers: Array<(p: { nodes: string[] }) => void> = [];
const unselectAllSpy = vi.fn();
vi.mock('vis-network/standalone', () => {
  class DataSet {
    update() {}
    add() {}
    remove() {}
  }
  class Network {
    on(event: string, cb: (p: { nodes: string[] }) => void) {
      if (event === 'click') clickHandlers.push(cb);
    }
    once() {}
    focus() {}
    selectNodes() {}
    unselectAll() {
      unselectAllSpy();
    }
    setOptions() {}
    fit() {}
    destroy() {}
  }
  return { DataSet, Network };
});

const topic = (id: string, domain: string): Topic => ({
  id,
  loc: `${domain}:${id}`,
  urn: `hrn:node:example.com:${domain}:${id}`,
  name: `Topic ${id}`,
  depth: 0,
  description: `About ${id}`,
  tags: [],
  domain,
  nodes: [],
});
const page = (...topics: Topic[]): GraphViewData => ({ topics, folderNodes: [], hierEdges: [] });

let m: Mounted<Record<string, unknown>> | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
  clickHandlers.length = 0;
  unselectAllSpy.mockClear();
  graphState.selectedNodeId = null;
});

async function mountGraph(data: GraphViewData) {
  const props = reactiveProps<Record<string, unknown>>({ data, basePath: '/app/memories/x' });
  m = mountComponent(TopicGraph as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  await vi.waitFor(() => expect(clickHandlers.length).toBeGreaterThan(0));
  return props;
}
const panel = () => m!.target.querySelector('.detail-panel');

describe('TopicGraph selected topic follows the loaded data (#3178)', () => {
  it('does not throw and drops the panel when a same-sized page replaces the selected topic', async () => {
    const props = await mountGraph(page(topic('a', 'alpha'), topic('b', 'beta')));
    clickHandlers[clickHandlers.length - 1]!({ nodes: ['a'] });
    await tick(2);
    expect(panel()?.textContent).toContain('Topic a');

    // Same node count, different memories: MemoryBrowser's {#key} does not fire.
    props.data = page(topic('c', 'gamma'), topic('d', 'delta'));
    await tick(3);

    expect(panel()).toBeNull();
    expect(m!.target.textContent).not.toContain('Topic a');
    expect(graphState.selectedNodeId).toBeNull();
  });

  it('keeps the panel, with the new data, when the selected topic is still loaded', async () => {
    const props = await mountGraph(page(topic('a', 'alpha'), topic('b', 'beta')));
    clickHandlers[clickHandlers.length - 1]!({ nodes: ['a'] });
    await tick(2);

    props.data = page(topic('a', 'alpha'), topic('c', 'gamma'));
    await tick(3);

    expect(panel()?.textContent).toContain('Topic a');
    expect(panel()?.querySelector('.domain-badge')?.textContent?.trim()).toBe('alpha');
  });

  it('shows the new description when the same topic reloads with changed content', async () => {
    const props = await mountGraph(page(topic('a', 'alpha')));
    clickHandlers[clickHandlers.length - 1]!({ nodes: ['a'] });
    await tick(2);

    props.data = page({ ...topic('a', 'alpha'), description: 'Rewritten' });
    await tick(3);

    expect(panel()?.textContent).toContain('Rewritten');
    expect(panel()?.textContent).not.toContain('About a');
  });
});

describe('TopicGraph clearing effect branches (#3222)', () => {
  // A shared id that is not the gone topic ('folder-x') is set before the swap.
  // After a plain click the clearing effect's own null write masks two guards:
  // the local selection reset (the panel reopening) and the canvas unselect.
  async function swapAwayWithOtherShared() {
    const props = await mountGraph(page(topic('a', 'alpha'), topic('b', 'beta')));
    clickHandlers[clickHandlers.length - 1]!({ nodes: ['a'] });
    await tick(2);
    graphState.selectedNodeId = 'folder-x';
    await tick(2);
    expect(panel()?.textContent).toContain('Topic a');
    unselectAllSpy.mockClear();
    props.data = page(topic('c', 'gamma'), topic('d', 'delta'));
    await tick(3);
    return props;
  }

  it('leaves a different shared selection alone when the selected topic goes away', async () => {
    await swapAwayWithOtherShared();
    expect(graphState.selectedNodeId).toBe('folder-x');
  });

  it('does not reopen the panel when the dropped topic returns', async () => {
    const props = await swapAwayWithOtherShared();
    expect(panel()).toBeNull();
    props.data = page(topic('a', 'alpha'), topic('c', 'gamma'));
    await tick(3);
    expect(panel()).toBeNull();
  });

  it('clears the canvas selection when the selected topic goes away', async () => {
    await swapAwayWithOtherShared();
    expect(unselectAllSpy).toHaveBeenCalled();
  });

  it('clears a tree-driven selection when its topic is no longer loaded', async () => {
    const props = await mountGraph(page(topic('a', 'alpha'), topic('b', 'beta')));
    graphState.selectedNodeId = 'b';
    await tick(3);
    expect(panel()?.textContent).toContain('Topic b');
    unselectAllSpy.mockClear();

    props.data = page(topic('c', 'gamma'), topic('d', 'delta'));
    await tick(3);

    expect(panel()).toBeNull();
    expect(graphState.selectedNodeId).toBeNull();
    expect(unselectAllSpy).toHaveBeenCalled();
  });
});
