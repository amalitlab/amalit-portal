/**
 * portal#3640 — a translation of the preview sentence that lost its {name} placeholder must still show the sentence:
 * `splitAt` returns the whole text before and nothing after, so nothing is dropped and nothing crashes. The word-order
 * test next to this one covers a translation that has the placeholder.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';

vi.mock('$lib/i18n/t', async (importOriginal) => {
  const real = await importOriginal<typeof import('$lib/i18n/t')>();
  return { ...real, t: (id: string, text: string, vars?: Record<string, string>) => (id === 'app.staff.cast.preview.name' ? 'Der Name wird vergeben.' : real.t(id, text, vars)) };
});
import CastNamePreview from './CastNamePreview.svelte';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the preview sentence when a translation has no {name} placeholder (portal#3640)', () => {
  it('still shows the whole sentence, with the name after it in its translate=no span', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kind: 'ok', name: 'Steve', nameWarning: null }), { status: 200 })));
    vi.useFakeTimers();
    const m = mountComponent(CastNamePreview as never, reactiveProps({ appId: 'a1', agentId: 'ag1', name: 'Steve', reporting: 'none', reportsTo: '' }) as never);
    await vi.advanceTimersByTimeAsync(600);
    flushSync();
    await tick();
    const line = m.target.querySelector('[data-testid="cast-name-preview"] p');
    expect(line?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Der Name wird vergeben.Steve');
    expect(m.target.querySelector('span[translate="no"]')?.textContent).toBe('Steve');
    m.unmount();
  });
});
