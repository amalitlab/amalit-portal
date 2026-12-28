/**
 * portal#2697: the graph pane on the bounded route. Mounts the REAL component with a faked fetch (the portal proxy) and a faked
 * vis-network (it needs a canvas), and pins: one request when the pane opens, the cut notice per cause, one plain state per refusal
 * (none loops), the out-of-set notice, details through the light read only, a sealed abstract never shown, the label budget, the
 * hidden-types sentence, and the mount and teardown with a request in flight both ways.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, wait, captureUnhandledRejections, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { graphState } from './GraphState.svelte';
import BoundedGraph from './BoundedGraph.svelte';

type Handlers = Record<string, Array<(p: unknown) => void>>;
const net = {
  handlers: {} as Handlers,
  instances: 0,
  destroyed: 0,
  focus: vi.fn(),
  selectNodes: vi.fn(),
  unselectAll: vi.fn(),
  setOptions: vi.fn(),
  fit: vi.fn(),
  positions: {} as Record<string, { x: number; y: number }>,
  nodes: [] as Array<Record<string, unknown>>,
  edges: [] as Array<Record<string, unknown>>,
  options: {} as any,
};
vi.mock('vis-network/standalone', () => {
  class DataSet<T> { constructor(public items: T[]) {} }
  class Network {
    constructor(_el: unknown, data: { nodes: { items: Array<Record<string, unknown>> }; edges: { items: Array<Record<string, unknown>> } }, options: unknown) {
      net.instances++;
      net.options = options;
      net.nodes = data.nodes.items;
      net.edges = data.edges.items;
    }
    on(event: string, cb: (p: unknown) => void) { (net.handlers[event] ??= []).push(cb); }
    once(event: string, cb: (p: unknown) => void) { (net.handlers[event] ??= []).push(cb); }
    getScale() { return 1; }
    getViewPosition() { return { x: 0, y: 0 }; }
    getPositions() { return net.positions; }
    focus(...a: unknown[]) { net.focus(...a); }
    selectNodes(...a: unknown[]) { net.selectNodes(...a); }
    unselectAll() { net.unselectAll(); }
    setOptions(...a: unknown[]) { net.setOptions(...a); }
    fit() { net.fit(); }
    destroy() { net.destroyed++; }
  }
  return { DataSet, Network };
});

const route = (over: Record<string, unknown> = {}) => ({
  nodes: [
    { id: 'n-a', name: 'Alpha', kind: 'info' },
    { id: 'n-b', name: 'Beta', kind: 'info' },
    { id: 'n-c', name: 'Gamma', kind: 'comment' },
  ],
  edges: [[1, 0], [2, 1]],
  limits: { nodes: 5000, edges: 20000 },
  truncated: { nodes: false, edges: false },
  ...over,
});
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

let m: Mounted<Record<string, unknown>> | undefined;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  net.handlers = {}; net.instances = 0; net.destroyed = 0; net.positions = {}; net.nodes = []; net.edges = [];
  for (const f of [net.focus, net.selectNodes, net.unselectAll, net.setOptions, net.fit]) f.mockClear();
  graphState.selectedNodeId = null;
  graphState.searchResultNodeIds = null;
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  m?.unmount();
  m = undefined;
  vi.unstubAllGlobals();
  // A test that failed under fake timers must not leave a pending timer (the 429 countdown) for the next one.
  if (vi.isFakeTimers()) vi.clearAllTimers();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const settle = async () => { for (let i = 0; i < 25; i++) await tick(); await wait(0); for (let i = 0; i < 25; i++) await tick(); };
async function mount(props: Record<string, unknown> = {}) {
  const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1', ...props });
  m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
  if (!m.target.isConnected) document.body.appendChild(m.target);
  await settle();
  return m.target;
}
const graphCalls = () => fetchMock.mock.calls.filter(([u]) => String(u) === '/api/memories/mem-1/graph');
const q = (el: Element, id: string) => el.querySelector(`[data-testid="${id}"]`);

describe('the request', () => {
  it('fires once when the pane opens, to the portal proxy, and asks for no size', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    expect(graphCalls()).toHaveLength(0);
    const el = await mount();
    expect(graphCalls()).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe('/api/memories/mem-1/graph');
    expect(q(el, 'graph-count')!.textContent).toContain('2 of the 3 nodes shown; record, system and comment nodes are hidden. Links shown: 1.');
    expect(q(el, 'graph-canvas')!.getAttribute('role')).toBe('img');
    expect(q(el, 'graph-canvas')!.getAttribute('aria-label')).toBe('Graph of 2 nodes and 1 link. The Nodes tab lists the same memory.');
    expect([...el.querySelectorAll('[data-testid="graph-legend"] li')].map((li) => li.textContent?.trim())).toEqual(['info']);
  });
  it('hover and click never fetch the set again', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: 'About alpha', sealed: false } }) : ok(route())));
    await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    expect(graphCalls()).toHaveLength(1);
  });
});

describe('what is drawn', () => {
  it('maps the index pairs to the right node ids, in a shuffled order, and hides the hidden types', async () => {
    fetchMock.mockResolvedValue(ok(route({
      nodes: [{ id: 'z', name: 'Z', kind: 'info' }, { id: 'a', name: 'A', kind: 'info' }, { id: 'c', name: 'C', kind: 'comment' }, { id: 'm', name: 'M', kind: 'info' }],
      edges: [[0, 1], [3, 0], [2, 1]],
    })));
    await mount();
    expect(net.nodes.map((n) => n.id)).toEqual(['z', 'a', 'm']);
    expect(net.edges.map((e) => [e.from, e.to])).toEqual([['z', 'a'], ['m', 'z']]);
  });
  it('turning the hidden types on draws them; a set of only hidden kinds says so, never "empty"', async () => {
    fetchMock.mockResolvedValue(ok(route({ nodes: [{ id: 'c1', name: 'c1', kind: 'comment' }, { id: 'r1', name: 'r1', kind: 'record' }], edges: [[0, 1]] })));
    const el = await mount();
    expect(q(el, 'graph-hidden-only')!.textContent).toMatch(/all of hidden types/);
    expect(q(el, 'graph-empty')).toBeNull();
    expect(net.instances).toBe(0);
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    expect(q(el, 'graph-hidden-only')).toBeNull();
    expect(net.nodes.map((n) => n.id)).toEqual(['c1', 'r1']);
  });
  it('a memory with no nodes at all says so', async () => {
    fetchMock.mockResolvedValue(ok(route({ nodes: [], edges: [] })));
    const el = await mount();
    expect(q(el, 'graph-empty')).not.toBeNull();
    expect(q(el, 'graph-hidden-only')).toBeNull();
  });
});

describe('the cut notice sits in the pane, one text per cause', () => {
  it.each([
    [{ nodes: false, edges: false }, []],
    [{ nodes: true, edges: false }, ['Showing the 5,000 most recently changed nodes; the others are not shown.']],
    [{ nodes: false, edges: true }, ['Showing 20,000 of the links between these nodes.']],
    [{ nodes: true, edges: true }, ['Showing the 5,000 most recently changed nodes; the others are not shown.', 'Showing 20,000 of the links between these nodes.']],
  ])('truncated %j', async (truncated, expected) => {
    fetchMock.mockResolvedValue(ok(route({ truncated })));
    const el = await mount();
    const pane = q(el, 'graph-pane')!;
    expect([...pane.querySelectorAll('[data-testid="graph-cut-notice"]')].map((n) => n.textContent?.trim())).toEqual(expected);
    // Inside the pane's live region, above the canvas: visible without scrolling, not a toast.
    for (const n of pane.querySelectorAll('[data-testid="graph-cut-notice"]')) {
      expect(n.closest('[role="status"]')).not.toBeNull();
      expect(n.compareDocumentPosition(q(el, 'graph-canvas')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });
});

describe('every answer has its own plain state, and none loops', () => {
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    new Response(body === null ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const cases: Array<[string, () => Response, RegExp, string]> = [
    ['404 MEMORY_NOT_FOUND', () => answer(404, { error: 'x', code: 'MEMORY_NOT_FOUND' }), /isn't available for this memory/, 'memory-unavailable'],
    ['404 without the code', () => answer(404, { error: 'Not found' }), /not available on this server/, 'route-off'],
    ['400', () => answer(400, { error: 'x', code: 'INVALID_LIMIT' }), /request was refused/, 'bad-limit'],
    ['401', () => answer(401, { error: 'x', code: 'UNAUTHENTICATED' }), /Sign in again/, 'unauthenticated'],
    ['403', () => answer(403, { error: 'x', code: 'FORBIDDEN' }), /do not have access/, 'forbidden'],
    ['500', () => answer(500, { error: 'x', code: 'INTERNAL_SERVER_ERROR', requestId: 'req-9' }), /request req-9/, 'fault'],
    ['a body that is not the route', () => answer(200, { hello: 1 }), /Something went wrong/, 'fault'],
  ];
  it.each(cases)('%s', async (_name, make, text, kind) => {
    fetchMock.mockImplementation(async () => make());
    const el = await mount();
    const state = q(el, 'graph-state')!;
    expect(state.textContent).toMatch(text);
    expect(state.getAttribute('data-kind')).toBe(kind);
    expect(net.instances).toBe(0);
    await wait(30);
    expect(graphCalls()).toHaveLength(1); // nothing retried by itself
  });
  it('404 MEMORY_NOT_FOUND never says the memory does not exist', async () => {
    fetchMock.mockImplementation(async () => answer(404, { code: 'MEMORY_NOT_FOUND' }));
    const el = await mount();
    expect(el.textContent).not.toMatch(/doesn.t exist|does not exist/i);
  });
  it('a network failure is its own state, with a way to try again that asks once', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(ok(route()));
    const el = await mount();
    expect(q(el, 'graph-state')!.getAttribute('data-kind')).toBe('network');
    expect(graphCalls()).toHaveLength(1);
    (q(el, 'graph-retry') as HTMLButtonElement).click();
    await settle();
    expect(graphCalls()).toHaveLength(2);
    expect(q(el, 'graph-state')).toBeNull();
  });
  it('401 offers the sign-in, returning to this tab', async () => {
    fetchMock.mockImplementation(async () => answer(401, { code: 'UNAUTHENTICATED' }));
    const el = await mount();
    const a = el.querySelector('a[href^="/signin"]') as HTMLAnchorElement;
    expect(decodeURIComponent(a.getAttribute('href')!)).toBe('/signin?redirect=/app/memories/mem-1/graph');
  });
  it('429 honours Retry-After: the button stays off until it has passed, and nothing retries by itself', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => answer(429, null, { 'retry-after': '3' }));
    const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
    m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
    document.body.appendChild(m.target);
    await vi.advanceTimersByTimeAsync(10);
    const el = m.target;
    const retry = q(el, 'graph-retry') as HTMLButtonElement;
    expect(q(el, 'graph-retry-in')!.textContent).toMatch(/3 seconds/);
    expect(q(el, 'graph-state')!.closest('[role="status"]')!.textContent).not.toMatch(/seconds/);
    expect(retry.disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(retry.disabled).toBe(true);
    expect(graphCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1100);
    expect(retry.disabled).toBe(false);
    expect(graphCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(graphCalls()).toHaveLength(1);
  });
});

describe('a node outside the returned set', () => {
  it('?focus= for a node not in the set shows the notice, no error, no focus call', async () => {
    fetchMock.mockResolvedValue(ok(route({ truncated: { nodes: true, edges: false } })));
    const el = await mount({ focusId: 'not-here' });
    expect(q(el, 'graph-out-of-set')!.textContent).toBe('That node is not among the 5,000 most recently changed, so the graph does not show it.');
    expect(q(el, 'graph-state')).toBeNull();
    net.handlers.stabilizationIterationsDone?.forEach((h) => h(null));
    expect(net.focus).not.toHaveBeenCalled();
  });
  it('?focus= for a node in the set focuses it and shows no notice', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    const el = await mount({ focusId: 'n-b' });
    expect(q(el, 'graph-out-of-set')).toBeNull();
    net.handlers.stabilizationIterationsDone!.forEach((h) => h(null));
    expect(net.focus).toHaveBeenCalledWith('n-b', expect.anything());
  });
  it('a search with any hit outside the set shows the notice; one with every hit inside does not', async () => {
    fetchMock.mockImplementation(async () => ok(route())); // a fresh body per mount: a Response is read once
    graphState.searchResultNodeIds = new Set(['x1', 'x2']);
    const el = await mount();
    expect(q(el, 'graph-out-of-set')).not.toBeNull();
    m!.unmount();
    document.body.innerHTML = '';
    graphState.searchResultNodeIds = new Set(['x1', 'n-a']);
    const el2 = await mount();
    expect(q(el2, 'graph-out-of-set')).not.toBeNull();
    m!.unmount();
    document.body.innerHTML = '';
    graphState.searchResultNodeIds = new Set(['n-a', 'n-b']);
    const el3 = await mount();
    expect(q(el3, 'graph-out-of-set')).toBeNull();
  });
  it('a row picked elsewhere that is in the set highlights it; one that is not does nothing to the graph', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: null, sealed: false } }) : ok(route())));
    await mount();
    graphState.selectedNodeId = 'outside';
    await settle();
    expect(net.selectNodes).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes('/graph/node/'))).toHaveLength(0);
    graphState.selectedNodeId = 'n-a';
    await settle();
    expect(net.selectNodes).toHaveBeenCalledWith(['n-a']);
  });
});

describe('details on click', () => {
  const detail = (over: Record<string, unknown> = {}) => ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false, ...over } });
  it('come from the light read of that one node, and show its summary', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? detail() : ok(route())));
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain('/api/memories/mem-1/graph/node/n-a');
    expect(q(el, 'graph-detail-body')!.textContent).toContain('About alpha.');
    expect(el.querySelector('[data-testid="graph-details"] a')!.getAttribute('href')).toBe('/app/memories/mem-1/nodes/n-a');
  });
  it('an encrypted abstract shows the locked state and never the stored text', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? detail({ abstract: null, sealed: true }) : ok(route())));
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    expect(q(el, 'graph-detail-sealed')!.textContent).toMatch(/Encrypted/);
    expect(el.textContent).not.toContain('enc:v1');
  });
  it('even if a sealed abstract reached the page as text it is not shown', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? detail({ abstract: 'enc:v1:ZGF0YQ==', sealed: true }) : ok(route())));
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    expect(el.textContent).not.toContain('enc:v1');
  });
  it('a late answer for a node the person has moved off is dropped', async () => {
    let answerA!: (r: Response) => void;
    fetchMock.mockImplementation((u: string) => {
      const url = String(u);
      if (url.endsWith('/graph/node/n-a')) return new Promise<Response>((r) => { answerA = r; });
      if (url.endsWith('/graph/node/n-b')) return Promise.resolve(detail({ id: 'n-b', name: 'Beta', abstract: 'About beta.' }));
      return Promise.resolve(ok(route()));
    });
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle(); // the read for n-a is out and unanswered
    net.handlers.click![0]!({ nodes: ['n-b'] });
    await settle();
    answerA(detail({ abstract: 'About alpha.' }));
    await settle();
    expect(q(el, 'graph-detail-body')!.textContent).toContain('About beta.');
    expect(el.textContent).not.toContain('About alpha.');
  });
});

describe('the label budget', () => {
  const crowd = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`n${i}`, { x: i % 50, y: Math.floor(i / 50) }]));
  it('labels are drawn only while at most 300 nodes are inside the view, edges are always straight', async () => {
    vi.useFakeTimers();
    // jsdom has no layout: the view is a 1000 x 1000 box around the origin, which holds every node of `crowd`.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 1000, height: 1000, top: 0, left: 0, right: 1000, bottom: 1000, x: 0, y: 0, toJSON() {} });
    fetchMock.mockImplementation(async () => ok(route()));
    const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
    m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
    document.body.appendChild(m.target);
    await vi.advanceTimersByTimeAsync(50);
    expect(net.instances).toBe(1);
    expect(net.handlers.zoom).toBeDefined();
    net.positions = crowd(301);
    net.handlers.zoom![0]!(null);
    await vi.advanceTimersByTimeAsync(200);
    expect(net.setOptions).toHaveBeenLastCalledWith({ nodes: { font: { size: 0 } } });
    net.positions = crowd(300);
    net.handlers.zoom![0]!(null);
    await vi.advanceTimersByTimeAsync(200);
    expect(net.setOptions).toHaveBeenLastCalledWith({ nodes: { font: { size: 12 } } });
  });
});

describe('mount and teardown, with a request in flight both ways', () => {
  it('leaving before the answer arrives: the late answer draws nothing and throws nothing', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { answer = r; }));
    const thrown = await captureUnhandledRejections(async () => {
      await mount();
      expect(net.instances).toBe(0);
      m!.unmount();
      m = undefined;
      answer(ok(route()));
      await settle();
    });
    expect(thrown).toEqual([]);
    expect(net.instances).toBe(0);
    expect(fetchMock.mock.calls[0]![1].signal.aborted).toBe(true);
  });
  it('the answer arriving after the person left, as a non-abort path, is still dropped (a fetch that ignores the signal)', async () => {
    let answer!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { answer = r; }));
    const thrown = await captureUnhandledRejections(async () => {
      await mount();
      m!.unmount();
      m = undefined;
      answer(new Response('{"code":"MEMORY_NOT_FOUND"}', { status: 404 }));
      await settle();
    });
    expect(thrown).toEqual([]);
  });
  it('leaving keeps the tree and table selection; closing the details clears only the pane\'s own', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    await mount();
    expect(net.instances).toBe(1);
    graphState.selectedNodeId = 'n-a';
    m!.unmount();
    m = undefined;
    expect(net.destroyed).toBe(1);
    expect(graphState.selectedNodeId).toBe('n-a');
  });
  it('leaving between the answer and the dynamic import finishing draws no network', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    const thrown = await captureUnhandledRejections(async () => {
      const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
      m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
      document.body.appendChild(m.target);
      for (let i = 0; i < 6; i++) await tick();
      m.unmount();
      m = undefined;
      await settle();
    });
    expect(thrown).toEqual([]);
    expect(net.destroyed).toBe(net.instances);
  });
  it('turning the hidden types on rebuilds the network and destroys the old one', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    const el = await mount();
    expect(net.instances).toBe(1);
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    expect(net.instances).toBe(2);
    expect(net.destroyed).toBe(1);
  });
});

describe('delta from review (#3703)', () => {
  it('an out-of-set notice for a whole (uncut) memory does not claim the node is older', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    const el = await mount({ focusId: 'gone' });
    expect(q(el, 'graph-out-of-set')!.textContent).toBe('That node is not in this graph. It may have been deleted, or you cannot read it.');
  });
  it('?focus= on a node of a hidden type says so, and the toggle then draws it', async () => {
    fetchMock.mockResolvedValue(ok(route()));
    const el = await mount({ focusId: 'n-c' });
    expect(q(el, 'graph-focus-hidden')).not.toBeNull();
    expect(q(el, 'graph-out-of-set')).toBeNull();
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    expect(q(el, 'graph-focus-hidden')).toBeNull();
  });
  it('the hidden-types checkbox is not offered in a refusal or while loading', async () => {
    fetchMock.mockImplementation(async () => new Response('{"code":"FORBIDDEN"}', { status: 403 }));
    const el = await mount();
    expect(el.querySelector('input[type="checkbox"]')).toBeNull();
  });
  it('the details close when their node goes with a hidden type', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? ok({ found: true, node: { id: 'n-c', name: 'Gamma', kind: 'comment', abstract: null, sealed: false } }) : ok(route())));
    const el = await mount();
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    net.handlers.click![net.handlers.click!.length - 1]!({ nodes: ['n-c'] });
    await settle();
    expect(q(el, 'graph-details')).not.toBeNull();
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    expect(q(el, 'graph-details')).toBeNull();
  });
  it('a set over 300 nodes is drawn without labels from the first frame', async () => {
    const nodes = Array.from({ length: 301 }, (_, i) => ({ id: `i${i}`, name: `N${i}`, kind: 'info' }));
    fetchMock.mockResolvedValue(ok(route({ nodes, edges: [] })));
    await mount();
    expect(net.options.nodes.font.size).toBe(0);
  });
});

describe('follow-ups (#3704)', () => {
  const detailOk = () => ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false } });
  const withDetails = () => fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? detailOk() : ok(route())));

  it('closing the details clears only the pane\'s own selection, not one the tree or table set since', async () => {
    withDetails();
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    expect(graphState.selectedNodeId).toBe('n-a');
    graphState.selectedNodeId = 'row-outside-the-set'; // the tree picked a node the graph does not hold
    await settle();
    (el.querySelector('[data-testid="graph-details"] button') as HTMLButtonElement).click();
    await settle();
    expect(graphState.selectedNodeId).toBe('row-outside-the-set');
    // and the pane's own selection is cleared when nothing else took it
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    (el.querySelector('[data-testid="graph-details"] button') as HTMLButtonElement).click();
    await settle();
    expect(graphState.selectedNodeId).toBeNull();
  });

  it('the ticking retry line is not a live region, and neither is anything it sits in', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => new Response(null, { status: 429, headers: { 'retry-after': '2' } }));
    const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
    m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
    document.body.appendChild(m.target);
    await vi.advanceTimersByTimeAsync(10);
    const line = q(m.target, 'graph-retry-in')!;
    expect(line.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
    expect(line.hasAttribute('role')).toBe(false);
    expect(line.hasAttribute('aria-live')).toBe(false);
  });

  it('the end of a 429 wait is announced once, in the live region, and not before', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async () => new Response(null, { status: 429, headers: { 'retry-after': '2' } }));
    const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
    m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
    document.body.appendChild(m.target);
    await vi.advanceTimersByTimeAsync(10);
    expect(q(m.target, 'graph-retry-ready')).toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    expect(q(m.target, 'graph-retry-ready')).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    const ready = q(m.target, 'graph-retry-ready')!;
    expect(ready.textContent).toBe('You can try again now.');
    expect(ready.closest('[role="status"]')).not.toBeNull();
    expect(q(m.target, 'graph-retry-in')).toBeNull();
  });

  it('a click on a node moves focus to its details; Escape closes them and returns focus to the graph', async () => {
    withDetails();
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    const panel = q(el, 'graph-details') as HTMLElement;
    expect(panel.getAttribute('role')).toBe('region');
    expect(panel.getAttribute('aria-label')).toBe('Node details');
    expect(document.activeElement).toBe(panel);
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect(q(el, 'graph-details')).toBeNull();
    expect(document.activeElement).toBe(q(el, 'graph-canvas'));
  });

  it('Escape with no details open does nothing, and a row picked in the tree does not take focus', async () => {
    withDetails();
    const el = await mount();
    const before = document.activeElement;
    (q(el, 'graph-pane') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.activeElement).toBe(before);
    graphState.selectedNodeId = 'n-a';
    await settle();
    expect(q(el, 'graph-details')).not.toBeNull();
    expect(document.activeElement).not.toBe(q(el, 'graph-details'));
  });

  it('no toolbar strip above a refusal, and one above a graph', async () => {
    fetchMock.mockImplementation(async () => new Response('{"code":"FORBIDDEN"}', { status: 403 }));
    const el = await mount();
    expect(el.querySelector('[data-testid="graph-pane"] > div.border-b')).toBeNull();
    m!.unmount();
    document.body.innerHTML = '';
    fetchMock.mockImplementation(async () => ok(route()));
    const el2 = await mount();
    expect(el2.querySelector('[data-testid="graph-pane"] > div.border-b input[type="checkbox"]')).not.toBeNull();
  });

  it('the out-of-set sentence follows truncated.nodes alone: edges cut does not make it "older"', async () => {
    for (const [truncated, text] of [
      [{ nodes: true, edges: false }, /most recently changed/],
      [{ nodes: false, edges: true }, /not in this graph/],
      [{ nodes: false, edges: false }, /not in this graph/],
    ] as const) {
      fetchMock.mockImplementation(async () => ok(route({ truncated })));
      const el = await mount({ focusId: 'gone' });
      expect(q(el, 'graph-out-of-set')!.textContent).toMatch(text);
      m!.unmount();
      document.body.innerHTML = '';
    }
  });

  it('one node and one link read as singular; more than eight kinds each get their own dot in the legend', async () => {
    fetchMock.mockImplementation(async () => ok(route({ nodes: [{ id: 'a', name: 'A', kind: 'info' }], edges: [] })));
    const el = await mount();
    expect(q(el, 'graph-count')!.textContent).toContain('1 node shown');
    expect(q(el, 'graph-canvas')!.getAttribute('aria-label')).toContain('1 node and 0 links');
    m!.unmount();
    document.body.innerHTML = '';
    const kinds = Array.from({ length: 12 }, (_, i) => `k${String(i).padStart(2, '0')}`);
    fetchMock.mockImplementation(async () => ok(route({ nodes: kinds.map((k) => ({ id: k, name: k, kind: k })), edges: [] })));
    const el2 = await mount();
    const fills = [...el2.querySelectorAll('[data-testid="graph-legend"] circle')].map((c) => c.getAttribute('fill'));
    expect(fills).toHaveLength(12);
    expect(new Set(fills).size).toBe(12);
    expect(new Set(net.nodes.map((n) => (n.color as { background: string }).background)).size).toBe(12);
  });
});

describe('review of #3706', () => {
  it('turning the hidden types on does not move the colour of a kind that was already drawn', async () => {
    fetchMock.mockImplementation(async () => ok(route()));
    const el = await mount();
    const bg = (id: string) => (net.nodes.find((n) => n.id === id)!.color as { background: string }).background;
    const dot = (kind: string) => [...el.querySelectorAll('[data-testid="graph-legend"] li')].find((li) => li.textContent?.trim() === kind)!.querySelector('circle')!.getAttribute('fill');
    const before = bg('n-a');
    expect(dot('info')).toBe(before);
    (el.querySelector('input[type="checkbox"]') as HTMLInputElement).click();
    await settle();
    expect(bg('n-a')).toBe(before);
    expect(dot('info')).toBe(before);
  });

  it('the details close button hands focus back to the graph, as Escape does', async () => {
    fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: null, sealed: false } }) : ok(route())));
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    (q(el, 'graph-details-close') as HTMLButtonElement).focus();
    (q(el, 'graph-details-close') as HTMLButtonElement).click();
    await settle();
    expect(q(el, 'graph-details')).toBeNull();
    expect(document.activeElement).toBe(q(el, 'graph-canvas'));
  });

  it('a retry after a 429 clears the old "try again now" line', async () => {
    vi.useFakeTimers();
    let n = 0;
    fetchMock.mockImplementation(async () => (++n === 1 ? new Response(null, { status: 429, headers: { 'retry-after': '1' } }) : new Promise(() => {})));
    const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
    m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
    document.body.appendChild(m.target);
    await vi.advanceTimersByTimeAsync(1500);
    expect(q(m.target, 'graph-retry-ready')).not.toBeNull();
    (q(m.target, 'graph-retry') as HTMLButtonElement).click();
    await vi.advanceTimersByTimeAsync(10);
    expect(q(m.target, 'graph-retry-ready')).toBeNull();
  });

  it('the hidden-types count line reads "1 of the 2 nodes shown" for one shown of two', async () => {
    fetchMock.mockImplementation(async () => ok(route({ nodes: [{ id: 'a', name: 'A', kind: 'info' }, { id: 'c', name: 'C', kind: 'comment' }], edges: [] })));
    const el = await mount();
    expect(q(el, 'graph-count')!.textContent).toContain('1 of the 2 nodes shown');
  });
});

describe('pins from the review of #3706 (#3707)', () => {
  const nodeAnswer = () => ok({ found: true, node: { id: 'n-a', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false } });
  const withDetails = () => fetchMock.mockImplementation(async (u: string) => (String(u).includes('/graph/node/') ? nodeAnswer() : ok(route())));

  it('closing the details moves focus only when the details held it', async () => {
    withDetails();
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    const elsewhere = document.createElement('button');
    document.body.appendChild(elsewhere);
    elsewhere.focus();
    // `click()` does not move focus: the close runs while focus is on the other button.
    (q(el, 'graph-details-close') as HTMLButtonElement).click();
    await settle();
    expect(q(el, 'graph-details')).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('closing hands focus back to the graph only while the graph is still on the page', async () => {
    withDetails();
    const el = await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    await settle();
    const canvas = q(el, 'graph-canvas') as HTMLElement;
    const focusSpy = vi.spyOn(canvas, 'focus');
    (q(el, 'graph-details') as HTMLElement).focus();
    (q(el, 'graph-details-close') as HTMLButtonElement).click();
    m!.target.remove(); // the graph leaves the page between the close and the next tick; the pane is not torn down yet
    await settle();
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('a canvas click that was superseded before its tick reaches neither the focus nor the read', async () => {
    withDetails();
    await mount();
    net.handlers.click![0]!({ nodes: ['n-a'] });
    net.handlers.click![0]!({ nodes: ['n-b'] }); // same turn: n-a is superseded at the guard after `await tick()`
    await settle();
    const reads = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('/graph/node/'));
    expect(reads).toEqual(['/api/memories/mem-1/graph/node/n-b']);
  });
});
