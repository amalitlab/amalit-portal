/** The shared frame (Holger, 2026-12-30): the root layout measures the sticky top bar into `--nav-h`, and stops watching it on unmount. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import Layout from './+layout.svelte';

let observers: Array<{ cb: () => void; observed: Element[]; disconnected: boolean }>;
beforeEach(() => {
  observers = [];
  window.matchMedia = ((q: string) => ({ media: q, matches: true, addEventListener() {}, removeEventListener() {} })) as never;
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(64);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mountLayout(): Mounted<Record<string, unknown>> {
  const children = createRawSnippet(() => ({ render: () => '<p>page</p>' }));
  const m = mountComponent(Layout as never, { data: { user: null }, children } as never) as Mounted<Record<string, unknown>>;
  flushSync();
  return m;
}
const frame = (t: HTMLElement) => t.querySelector<HTMLElement>('[style*="--nav-h"]')!;

describe('the shared frame measures its top bar', () => {
  it('sets --nav-h to the bar height, follows a resize, and disconnects on unmount', () => {
    vi.stubGlobal('ResizeObserver', class {
      rec = { cb: () => {}, observed: [] as Element[], disconnected: false };
      constructor(cb: () => void) { this.rec.cb = cb; observers.push(this.rec); }
      observe(el: Element) { this.rec.observed.push(el); }
      disconnect() { this.rec.disconnected = true; }
    });
    const m = mountLayout();
    expect(frame(m.target).style.getPropertyValue('--nav-h')).toBe('64px');
    expect(observers).toHaveLength(1);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(96);
    observers[0].cb();
    flushSync();
    expect(frame(m.target).style.getPropertyValue('--nav-h')).toBe('96px');
    m.unmount();
    expect(observers[0].disconnected).toBe(true);
  });

  it('without ResizeObserver it keeps the first measurement and does not throw', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const m = mountLayout();
    expect(frame(m.target).style.getPropertyValue('--nav-h')).toBe('64px');
    m.unmount();
  });
});
