/**
 * portal#3386 — the scroller's scroll padding follows the sticky header's measured height, so a
 * focused control is not left under it. jsdom has no layout: the height is stood in for, and what
 * focus then does is checked in real Chromium by scripts/test-data-table-focus-layout.mjs.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent } from '$lib/test/mountComponent';
import Harness from '$lib/test/DataTableFocusHarness.svelte';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('DataTable scroll padding under the sticky header (#3386)', () => {
  it('follows the header height, and stops watching the header on teardown', () => {
    let headerPx = 37;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'THEAD' ? headerPx : 0;
    });
    const instances: Array<{ cb: () => void; targets: Set<Element> }> = [];
    vi.stubGlobal('ResizeObserver', class {
      targets = new Set<Element>();
      constructor(readonly cb: () => void) { instances.push(this); }
      observe(el: Element) { this.targets.add(el); }
      unobserve(el: Element) { this.targets.delete(el); }
      disconnect() { this.targets.clear(); }
    });
    const m = mountComponent(Harness as never, {} as never);
    flushSync();
    const scroller = m.target.querySelector<HTMLElement>('[data-testid="data-table-scroller"]')!;
    const header = scroller.querySelector('thead')!;
    const watcher = instances.find((i) => i.targets.has(header))!;
    watcher.cb();
    flushSync();
    expect(scroller.style.getPropertyValue('--header-h')).toBe('37px');
    headerPx = 65;
    watcher.cb();
    flushSync();
    expect(scroller.style.getPropertyValue('--header-h')).toBe('65px');
    m.unmount();
    expect(watcher.targets.size).toBe(0);
  });
});
