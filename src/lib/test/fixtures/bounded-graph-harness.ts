// portal#2697: mounts the real BoundedGraph for scripts/test-graph-view.mjs. Loaded through Vite so `$lib` and the component's Svelte
// compile apply. Real Chromium is the point: vis-network draws on a canvas and its frame time is not something jsdom has.
import { mount } from 'svelte';
import BoundedGraph from '$lib/components/BoundedGraph.svelte';

export function mountBoundedGraph(target: HTMLElement, props: { memoryId: string; basePath: string; focusId?: string }) {
  return mount(BoundedGraph as never, { target, props: props as never });
}
