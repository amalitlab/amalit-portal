/**
 * portal#3308 — what the person sees under the cast dialog's Name field.
 *
 * Acceptance, mounted (the fetch lives in an effect a server render never runs):
 *  1. `steve` and `STEVE` show the final name and the server's warning;
 *  2. `Steve`, `McKay`, `de Vries` and a name with no cased letters show the final
 *     name and no warning;
 *  3. the name shown is the server's, byte for byte, never re-cased here;
 *  4. a failed preview shows nothing: no invented warning, no error, and the
 *     component has no way to block the cast (it renders no input and no button).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import CastNamePreview from './CastNamePreview.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  for (const m of mounted.splice(0)) m.unmount();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Answer = { kind: 'ok'; name: string; nameWarning: string | null } | { kind: 'failed' };
const WARNING = 'All lower case or all upper case. It is stored exactly as typed.';
const serverFor = (typed: string): Answer => ({
  kind: 'ok',
  name: typed,
  // The server's rule: set when the name has cased letters and is all lower or all upper case.
  nameWarning: typed.toLowerCase() !== typed.toUpperCase() && (typed === typed.toLowerCase() || typed === typed.toUpperCase()) ? WARNING : null,
});

function stubFetch(answer: (url: URL) => Answer | Promise<Answer> | 'reject') {
  const calls: URL[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input, 'http://localhost');
    calls.push(url);
    const a = await answer(url);
    if (a === 'reject') throw new TypeError('network');
    return new Response(JSON.stringify(a), { status: 200 });
  }));
  return calls;
}

async function mountPreview(props: Record<string, unknown>) {
  const p = reactiveProps({ appId: 'a1', agentId: 'ag1', name: '', reporting: 'none', reportsTo: '', ...props });
  vi.useFakeTimers();
  const m = mountComponent(CastNamePreview, p) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return { m, set: (next: Record<string, unknown>) => Object.assign(p, next) };
}
async function settle() {
  await vi.advanceTimersByTimeAsync(600);
  flushSync();
  await tick();
}
const text = (m: Mounted<Record<string, unknown>>) => m.target.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('the cast preview (portal#3308)', () => {
  it.each(['steve', 'STEVE'])('%s shows the final name and the warning', async (typed) => {
    stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m } = await mountPreview({ name: typed });
    await settle();
    expect(text(m)).toContain(`This worker will be called ${typed}`);
    expect(text(m)).toContain(WARNING);
  });

  it.each(['Steve', 'McKay', 'de Vries', '1234'])('%s shows the final name and no warning', async (typed) => {
    stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m } = await mountPreview({ name: typed });
    await settle();
    expect(text(m)).toContain(`This worker will be called ${typed}`);
    expect(text(m)).not.toContain(WARNING);
    expect(m.target.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the name the server gave, not the one typed', async () => {
    stubFetch(() => ({ kind: 'ok', name: 'Zed', nameWarning: null }));
    const { m } = await mountPreview({ name: 'zed' });
    await settle();
    expect(text(m)).toContain('This worker will be called Zed');
  });

  it.each(['failed', 'reject'] as const)('a %s preview shows nothing and invents no warning', async (mode) => {
    stubFetch(() => (mode === 'failed' ? { kind: 'failed' } : 'reject'));
    const { m } = await mountPreview({ name: 'steve' });
    await settle();
    expect(text(m)).toBe('');
    expect(m.target.querySelector('input, button, select')).toBeNull();
  });

  it('sends the cast\'s agent, name and team choice', async () => {
    const calls = stubFetch((u) => serverFor(u.searchParams.get('name')!));
    await mountPreview({ name: 'steve', reporting: 'head', reportsTo: 'w9' });
    await settle();
    expect(calls).toHaveLength(1);
    expect(calls[0]!.pathname).toBe('/app/apps/a1/cast-preview');
    expect(Object.fromEntries(calls[0]!.searchParams)).toStrictEqual({ agentId: 'ag1', name: 'steve', reporting: 'head', reportsTo: 'w9' });
  });

  it('asks once for a burst of typing, and for the last name', async () => {
    const calls = stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m, set } = await mountPreview({ name: 's' });
    for (const n of ['st', 'ste', 'stev', 'steve']) {
      set({ name: n });
      flushSync();
      await vi.advanceTimersByTimeAsync(50);
    }
    await settle();
    expect(calls.map((c) => c.searchParams.get('name'))).toStrictEqual(['steve']);
    expect(text(m)).toContain('This worker will be called steve');
  });

  it('does not show an answer for a name that is no longer typed', async () => {
    let release!: (a: Answer) => void;
    const slow = new Promise<Answer>((r) => (release = r));
    const calls = stubFetch((u) => (u.searchParams.get('name') === 'steve' ? slow : serverFor(u.searchParams.get('name')!)));
    const { m, set } = await mountPreview({ name: 'steve' });
    await settle();
    set({ name: 'Steve' });
    flushSync();
    await settle();
    release({ kind: 'ok', name: 'steve', nameWarning: WARNING });
    await settle();
    expect(calls).toHaveLength(2);
    expect(text(m)).toContain('This worker will be called Steve');
    expect(text(m)).not.toContain(WARNING);
  });

  it('stops showing an answer the moment the name typed is no longer the name it was for', async () => {
    stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m, set } = await mountPreview({ name: 'steve' });
    await settle();
    expect(text(m)).toContain('This worker will be called steve');
    set({ name: 'steve1' });
    flushSync();
    await vi.advanceTimersByTimeAsync(100);
    expect(text(m)).toBe('');
    await settle();
    expect(text(m)).toContain('This worker will be called steve1');
  });

  it('asks for the trimmed name', async () => {
    const calls = stubFetch((u) => serverFor(u.searchParams.get('name')!));
    await mountPreview({ name: '  steve  ' });
    await settle();
    expect(calls[0]!.searchParams.get('name')).toBe('steve');
  });

  it.each([
    ['no name', { name: '  ' }],
    ['no agent', { agentId: '' }],
    ['head chosen but no head', { reporting: 'head', reportsTo: '' }],
  ])('%s: no request, nothing shown', async (_, props) => {
    const calls = stubFetch(() => serverFor('x'));
    const { m } = await mountPreview({ name: 'steve', ...props });
    await settle();
    expect(calls).toHaveLength(0);
    expect(text(m)).toBe('');
  });

  it('treats a form value that is not seeded yet as empty, not as a crash', async () => {
    const calls = stubFetch(() => serverFor('x'));
    const { m } = await mountPreview({ name: 'steve', reporting: undefined, reportsTo: undefined, agentId: undefined });
    await settle();
    expect(calls).toHaveLength(0);
    expect(text(m)).toBe('');
  });

  it('is torn down without a crash when the answer lands after unmount', async () => {
    let release!: (a: Answer) => void;
    const slow = new Promise<Answer>((r) => (release = r));
    stubFetch(() => slow);
    const { m } = await mountPreview({ name: 'steve' });
    await vi.advanceTimersByTimeAsync(600);
    // The component is mounted and asking (the answer is still in flight) before it is torn down.
    expect(m.target.querySelector('[data-testid="cast-name-preview"]')).not.toBeNull();
    m.unmount();
    mounted.length = 0;
    release({ kind: 'ok', name: 'steve', nameWarning: WARNING });
    await vi.advanceTimersByTimeAsync(10);
    expect(document.body.textContent).not.toContain('This worker will be called');
  });

  // portal#3632
  it('keeps the name in its own translate=no span inside one sentence', async () => {
    stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m } = await mountPreview({ name: 'Steve' });
    await settle();
    const span = m.target.querySelector('[data-testid="cast-name-preview"] span[translate="no"]');
    expect(span?.textContent).toBe('Steve');
    expect(text(m)).toBe('This worker will be called Steve');
  });

  it('marks the server warning with a leading Note so it is not colour alone, and leaves its words as the server sent them', async () => {
    stubFetch(() => ({ kind: 'ok', name: 'steve', nameWarning: WARNING }));
    const { m } = await mountPreview({ name: 'steve' });
    await settle();
    expect(text(m)).toContain(`Note: ${WARNING}`);
  });

  it('reserves the name line while empty, so the help text under it does not jump', async () => {
    stubFetch((u) => serverFor(u.searchParams.get('name')!));
    const { m } = await mountPreview({ name: '' });
    const region = m.target.querySelector('[data-testid="cast-name-preview"]')!;
    // The region's own margin is dropped while it is idle (idle:m-0) and returns with the text, so the gap above the
    // line is padding inside the reserve: one 20px line plus 4px, which is what the shown line takes.
    expect(region.className).toMatch(/\bmin-h-6\b/);
    expect(region.className).toMatch(/\bpt-1\b/);
    expect(region.className).not.toMatch(/\bmt-1\b/);
  });

  it('is the region the Name field is described by', async () => {
    const { m } = await mountPreview({ name: '' });
    expect(m.target.querySelector('#castNamePreview')).toBe(m.target.querySelector('[data-testid="cast-name-preview"]'));
  });
});
