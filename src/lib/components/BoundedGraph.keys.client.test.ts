/**
 * portal#3707: the count lines and the canvas label come from the catalogue keys `graph.count-shown`, `graph.count-hidden-of` and
 * `graph.canvas-counts`. `t()` returns the default text today, so this stubs it to answer the key: a string typed inline, or a key
 * renamed on one side only, then shows up as text that is not the key.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountComponent, tick, wait, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import BoundedGraph from './BoundedGraph.svelte';

vi.mock('$lib/i18n/t', async (orig) => {
  const real = await orig<typeof import('$lib/i18n/t')>();
  return { ...real, t: (id: string, _default: string, vars?: Record<string, string>) => `[${id}${vars ? ` ${JSON.stringify(vars)}` : ''}]` };
});
vi.mock('vis-network/standalone', () => {
  class DataSet<T> { constructor(public items: T[]) {} }
  class Network {
    on() {} once() {} getScale() { return 1; } getViewPosition() { return { x: 0, y: 0 }; } getPositions() { return {}; }
    focus() {} selectNodes() {} unselectAll() {} setOptions() {} fit() {} destroy() {}
  }
  return { DataSet, Network };
});

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const body = (nodes: Array<{ id: string; name: string; kind: string }>) => ({ nodes, edges: [], limits: { nodes: 5000, edges: 20000 }, truncated: { nodes: false, edges: false } });
let m: Mounted<Record<string, unknown>> | undefined;
beforeEach(() => { vi.stubGlobal('fetch', vi.fn()); });
afterEach(() => { m?.unmount(); m = undefined; vi.unstubAllGlobals(); document.body.innerHTML = ''; });

async function mountWith(answer: unknown) {
  (fetch as ReturnType<typeof vi.fn>).mockImplementation(async () => ok(answer));
  const p = reactiveProps<Record<string, unknown>>({ memoryId: 'mem-1', basePath: '/app/memories/mem-1' });
  m = mountComponent(BoundedGraph as never, p as never) as Mounted<Record<string, unknown>>;
  document.body.appendChild(m.target);
  for (let i = 0; i < 25; i++) await tick();
  await wait(0);
  for (let i = 0; i < 25; i++) await tick();
  return m.target;
}
const q = (el: Element, id: string) => el.querySelector(`[data-testid="${id}"]`)!;

describe('the count lines and the canvas label come from their catalogue keys', () => {
  it('shows the count line from graph.count-shown, and the canvas label from graph.canvas-counts', async () => {
    const el = await mountWith(body([{ id: 'a', name: 'A', kind: 'info' }, { id: 'b', name: 'B', kind: 'info' }]));
    expect(q(el, 'graph-count').textContent).toContain('[graph.count-shown ');
    expect(q(el, 'graph-count').textContent).not.toContain('graph.count-hidden-of');
    expect(q(el, 'graph-canvas').getAttribute('aria-label')).toContain('[graph.canvas-counts ');
  });

  it('with hidden kinds in the set, the count line comes from graph.count-hidden-of', async () => {
    const el = await mountWith(body([{ id: 'a', name: 'A', kind: 'info' }, { id: 'c', name: 'C', kind: 'comment' }]));
    expect(q(el, 'graph-count').textContent).toContain('[graph.count-hidden-of ');
    expect(q(el, 'graph-count').textContent).not.toContain('graph.count-shown');
  });
});
