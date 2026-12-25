/**
 * portal#3632 — the preview sentence is one message with a {name} placeholder, so a translator may put the name
 * anywhere in it, and what follows the name is shown too.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';

vi.mock('$lib/i18n/t', async (importOriginal) => {
  const real = await importOriginal<typeof import('$lib/i18n/t')>();
  return { ...real, t: (id: string, text: string, vars?: Record<string, string>) => (id === 'app.staff.cast.preview.name' ? 'Der Name {name} wird vergeben.' : real.t(id, text, vars)) };
});
import CastNamePreview from './CastNamePreview.svelte';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the preview sentence in another word order (portal#3632)', () => {
  it('shows the text before the name, the name in its own translate=no span, and the text after it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ kind: 'ok', name: 'Steve', nameWarning: null }), { status: 200 })));
    vi.useFakeTimers();
    const m = mountComponent(CastNamePreview as never, reactiveProps({ appId: 'a1', agentId: 'ag1', name: 'Steve', reporting: 'none', reportsTo: '' }) as never);
    await vi.advanceTimersByTimeAsync(600);
    flushSync();
    await tick();
    expect(m.target.querySelector('span[translate="no"]')?.textContent).toBe('Steve');
    expect(m.target.querySelector('[data-testid="cast-name-preview"] p')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Der Name Steve wird vergeben.');
    m.unmount();
  });
});
