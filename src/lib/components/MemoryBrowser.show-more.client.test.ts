/**
 * portal#3476 (hrn:node:hadronmemory.com:specs:cor:api:120:04, ruling QQO page20): a server search shows one page of 20 and
 * a Show more button appends the next. The list never shows a node twice (offset pages of a vector search are not
 * stable), an unknown "more" keeps the button, and a new query starts again at the first page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import MemoryBrowser from './MemoryBrowser.svelte';
import { graphState } from './GraphState.svelte';
import { graphTeardowns } from '$lib/test/fixtures/graph-teardowns';

// The real graph clears the shared selection when it is torn down; this one does the same, so the page re-mounting it
// on an appended working set is seen here.
vi.mock('$lib/components/TopicGraph.svelte', async () => ({
  default: (await import('$lib/test/fixtures/graph-teardown-probe.svelte')).default,
}));

const NODES = [
  { id: 'n1', memoryId: 'mem-1', loc: 'a', name: 'Alpha', nodeType: 'info', tags: [], seq: null, isRunnable: false, description: null, outgoingEdges: [], incomingEdges: [] },
];
const hit = (i: number) => ({
  id: `hit-${i}`, memoryId: 'mem-1', loc: `h${i}`, name: `Hit ${i}`, nodeType: 'info', tags: [], seq: null, isRunnable: false,
  description: null, outgoingEdges: [], incomingEdges: [],
});
const page = (from: number, count: number, capped: boolean) => ({
  nodes: Array.from({ length: count }, (_, i) => hit(from + i)), total: null, capped,
});

const mounted: Array<Mounted<Record<string, unknown>>> = [];
let fetchMock: ReturnType<typeof vi.fn>;
let serve: (body: Record<string, unknown>) => Promise<unknown> | unknown;

beforeEach(() => {
  vi.useFakeTimers();
  serve = () => ({ nodes: [], total: 0 });
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/nodes/columns') {
      const { refs } = JSON.parse(init!.body as string) as { refs: string[] };
      return new Response(JSON.stringify({ rows: [], unavailable: refs, omitted: [] }));
    }
    if (url !== '/api/nodes/search') throw new Error(`Unexpected test request: ${url}`);
    return new Response(JSON.stringify(await serve(JSON.parse(init!.body as string))), { status: 200 });
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function mountBrowser() {
  const props = reactiveProps<Record<string, unknown>>({ nodes: NODES, basePath: '/app/memories/mem-1', forcedView: 'nodes', refreshKey: 0 });
  const m = mountComponent(MemoryBrowser as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m;
}

async function search(target: HTMLElement, text: string) {
  const input = target.querySelector<HTMLInputElement>('input[placeholder="Search content…"]')!;
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  await vi.advanceTimersByTimeAsync(400);
  await tick();
  flushSync();
}

const searchBodies = () =>
  fetchMock.mock.calls.filter(([url]) => url === '/api/nodes/search').map(([, init]) => JSON.parse((init as RequestInit).body as string));
const showMore = (target: HTMLElement) => target.querySelector<HTMLButtonElement>('button[data-show-more]');
const rows = (target: HTMLElement) => (target.textContent?.match(/Hit \d+/g) ?? []);
async function press(target: HTMLElement) {
  showMore(target)!.click();
  flushSync();
  await vi.advanceTimersByTimeAsync(50);
  await tick();
  flushSync();
}

describe('#3476: Show more under a capped server search', () => {
  it('offers Show more, says the list is the first matches, and appends the next 20 on a press', async () => {
    serve = (body) => (body.offset ? page(20, 20, true) : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    expect(rows(target)).toHaveLength(20);
    expect(showMore(target)).not.toBeNull();
    expect(target.textContent).toContain('Showing the first 20 matches');
    expect(searchBodies()[0].offset ?? 0).toBe(0);

    await press(target);
    expect(searchBodies().at(-1)).toMatchObject({ query: 'kelp', offset: 20 });
    // The list is windowed, so the count the notice gives is the whole list; the rows already shown stay first.
    expect(target.textContent).toContain('Showing the first 40 matches');
    expect(rows(target).slice(0, 2)).toEqual(['Hit 0', 'Hit 1']);
  });

  it('removes the button and the first-matches notice once the server says nothing follows', async () => {
    serve = (body) => (body.offset ? page(20, 5, false) : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    await press(target);
    expect(rows(target)).toHaveLength(25);
    expect(showMore(target)).toBeNull();
    expect(target.textContent).not.toContain('Showing the first');
    expect(target.textContent).toContain('No more matches');
  });

  it('moves focus to the notice when the last page takes the button away', async () => {
    serve = (body) => (body.offset ? page(20, 5, false) : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    showMore(target)!.focus();
    await press(target);
    await tick();
    flushSync();
    const status = [...target.querySelectorAll<HTMLElement>('[tabindex="-1"]')].find((e) => e.textContent?.includes('No more matches'));
    expect(status).toBeTruthy();
    expect(document.activeElement).toBe(status);
  });

  it('does not re-mount the graph for a page that adds nothing new', async () => {
    serve = (body) => (body.offset ? { nodes: [hit(0), hit(1)], total: null, capped: true } : page(0, 20, true));
    const props = reactiveProps<Record<string, unknown>>({ nodes: NODES, basePath: '/app/memories/mem-1', forcedView: 'graph', refreshKey: 0 });
    const m = mountComponent(MemoryBrowser as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await search(m.target, 'kelp');
    const before = graphTeardowns.count;
    await press(m.target);
    await tick();
    expect(graphTeardowns.count).toBe(before);
  });

  it('shows no button when nothing is capped', async () => {
    serve = () => page(0, 7, false);
    const { target } = mountBrowser();
    await search(target, 'kelp');
    expect(rows(target)).toHaveLength(7);
    expect(showMore(target)).toBeNull();
  });

  it('never lists a node twice when an offset page repeats an earlier hit', async () => {
    serve = (body) => (body.offset ? { nodes: [hit(19), hit(20), hit(21)], total: null, capped: false } : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    await press(target);
    const names = rows(target);
    expect(names).toHaveLength(22);
    expect(new Set(names).size).toBe(22);
  });

  it('asks for the next page from the rows the server sent, not the rows left after dropping a repeat', async () => {
    serve = (body) =>
      body.offset === 20 ? { nodes: [hit(19), hit(20)], total: null, capped: true } : body.offset ? page(60, 1, false) : page(0, 20, true);
    const { target } = mountBrowser();
    await search(target, 'kelp');
    await press(target);
    await press(target);
    expect(searchBodies().map((b) => b.offset ?? 0)).toEqual([0, 20, 22]);
  });

  it('an unknown "more" keeps the button; an empty next page ends the list with a plain note, not an error', async () => {
    serve = (body) => (body.offset ? { nodes: [], total: null, capped: false } : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    expect(showMore(target)).not.toBeNull();
    await press(target);
    expect(rows(target)).toHaveLength(20);
    expect(showMore(target)).toBeNull();
    expect(target.textContent).toContain('No more matches');
    expect(target.textContent).not.toContain('Search failed');
  });

  it('keeps the selected node when the graph re-mounts on the appended page', async () => {
    serve = (body) => (body.offset ? page(20, 20, true) : page(0, 20, true));
    const props = reactiveProps<Record<string, unknown>>({ nodes: NODES, basePath: '/app/memories/mem-1', forcedView: 'graph', refreshKey: 0 });
    const m = mountComponent(MemoryBrowser as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await search(m.target, 'kelp');
    graphState.selectedNodeId = 'hit-3';
    const before = graphTeardowns.count;
    await press(m.target);
    await tick();
    expect(graphTeardowns.count).toBeGreaterThan(before);
    expect(graphState.selectedNodeId).toBe('hit-3');
  });

  it('an empty next page ends the list even when the server still says capped', async () => {
    serve = (body) => (body.offset ? { nodes: [], total: null, capped: true } : page(0, 20, true));
    const { target } = mountBrowser();
    await search(target, 'kelp');
    await press(target);
    expect(showMore(target)).toBeNull();
    expect(target.textContent).toContain('No more matches');
    expect(searchBodies().map((b) => b.offset ?? 0)).toEqual([0, 20]);
  });

  it('disables the button while a request is in flight, and a second press sends nothing', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    serve = async (body) => {
      if (!body.offset) return page(0, 20, true);
      await gate;
      return page(20, 20, true);
    };
    const { target } = mountBrowser();
    await search(target, 'kelp');
    const focused = showMore(target)!;
    focused.focus();
    focused.click();
    flushSync();
    await vi.advanceTimersByTimeAsync(20);
    flushSync();
    const during = showMore(target);
    expect(document.activeElement).toBe(focused);
    expect(during?.getAttribute('aria-disabled')).toBe('true');
    expect(during?.textContent).toContain('Loading');
    during!.click();
    flushSync();
    release();
    await vi.advanceTimersByTimeAsync(50);
    await tick();
    flushSync();
    expect(searchBodies().filter((b) => b.offset === 20)).toHaveLength(1);
    expect(target.textContent).toContain('Showing the first 40 matches');
  });

  it('a new query starts again at the first page and drops a stale page of the old one', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    serve = async (body) => {
      if (body.query === 'kelp' && body.offset) { await gate; return page(100, 20, false); }
      return body.query === 'reef' ? page(200, 3, false) : page(0, 20, true);
    };
    const { target } = mountBrowser();
    await search(target, 'kelp');
    showMore(target)!.click();
    flushSync();
    await vi.advanceTimersByTimeAsync(20);
    await search(target, 'reef');
    release();
    await vi.advanceTimersByTimeAsync(50);
    await tick();
    flushSync();
    expect(searchBodies().at(-1)).toMatchObject({ query: 'reef' });
    expect(searchBodies().at(-1).offset ?? 0).toBe(0);
    expect(rows(target)).toEqual(['Hit 200', 'Hit 201', 'Hit 202']);
    expect(showMore(target)).toBeNull();
  });

  it('a failed next page keeps the rows, says so, and leaves the button to try again', async () => {
    serve = (body) => (body.offset ? { error: 'Search failed' } : page(0, 20, true));
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/api/nodes/columns') return new Response(JSON.stringify({ rows: [], unavailable: [], omitted: [] }));
      const body = JSON.parse(init!.body as string);
      return body.offset ? new Response(JSON.stringify({ error: 'Search failed' }), { status: 500 }) : new Response(JSON.stringify(page(0, 20, true)));
    });
    const { target } = mountBrowser();
    await search(target, 'kelp');
    await press(target);
    expect(rows(target)).toHaveLength(20);
    expect(target.textContent).toContain('Search failed');
    expect(showMore(target)?.getAttribute('aria-disabled')).toBe('false');
  });
});
