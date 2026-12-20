/** portal#3511 item 6: the field labels follow the language the way the rest of the copy does; they are not computed once at mount. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { localeProbe } from '$lib/test/locale-probe.svelte';
import ChatTurnLimits from './ChatTurnLimits.svelte';

vi.mock('$lib/i18n/t', async (orig) => {
  const real = await orig<typeof import('$lib/i18n/t')>();
  const { localeProbe: probe } = await import('$lib/test/locale-probe.svelte');
  return { ...real, t: (id: string, d: string, v?: Record<string, string>) => real.t(id, d, v) + probe.tag };
});

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { localeProbe.tag = ''; while (mounted.length) mounted.pop()!.unmount(); });

describe('ChatTurnLimits labels (portal#3511)', () => {
  it('re-render when the language changes', async () => {
    const m = mountComponent(ChatTurnLimits as never, { ownerId: 'a1', settings: null, maximums: null, action: '?/x' } as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    expect(m.target.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Longest message');
    localeProbe.tag = ' [fr]';
    flushSync();
    expect(m.target.querySelector('label[for="chatTurnLimit-inputChars"]')!.textContent).toBe('Longest message [fr]');
    expect(m.target.querySelector('#chatTurnLimit-inputCharsHelp')!.textContent).toMatch(/characters \[fr\]/);
  });
});
