/**
 * portal#3794 (LOCAL F2, BLIND F1): the page a 303 lands on is a hard load, and Kit's replaceState throws until its router is up
 * ("Cannot call replaceState(...) before router is initialized"), on onMount and on afterNavigate('enter') alike. So the address is cleaned
 * after the load settles, and tried again until the router takes it, never swallowed without a trace.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { dropQueryParamWhenReady } from './drop-param';

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, '', '/app/apps/a1/questions?status=all&asked=1');
  resetNavigationCalls();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); resetNavigationCalls(); window.history.replaceState(null, '', '/'); });

const replaced = () => navigationCalls.filter((c) => c.fn === 'replaceState').map((c) => c.args[0] as URL);

describe('dropQueryParamWhenReady', () => {
  it('does nothing in the call itself: the router is not up yet on a hard load', () => {
    dropQueryParamWhenReady('asked');
    expect(replaced()).toEqual([]);
  });
  it('then takes the parameter out and keeps the others', async () => {
    dropQueryParamWhenReady('asked');
    await vi.advanceTimersByTimeAsync(0);
    const urls = replaced();
    expect(urls).toHaveLength(1);
    expect(urls[0].searchParams.has('asked')).toBe(false);
    expect(urls[0].searchParams.get('status')).toBe('all');
  });
  it('while the router refuses, it tries again, and stops at the first success', async () => {
    let refusals = 2;
    navigationHooks.onReplaceState = () => { if (refusals-- > 0) throw new Error('Cannot call replaceState(...) before router is initialized'); };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    dropQueryParamWhenReady('asked');
    await vi.advanceTimersByTimeAsync(2000);
    expect(replaced()).toHaveLength(3);
    expect(warn).not.toHaveBeenCalled();
  });
  it('a router that never takes it ends after a bounded number of tries, and says so once', async () => {
    navigationHooks.onReplaceState = () => { throw new Error('Cannot call replaceState(...) before router is initialized'); };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    dropQueryParamWhenReady('asked');
    await vi.advanceTimersByTimeAsync(10_000);
    const tries = replaced().length;
    expect(tries).toBeGreaterThan(1);
    expect(tries).toBeLessThanOrEqual(21);
    expect(warn).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(replaced()).toHaveLength(tries);
  });
  it('the cancel it returns stops it: a page torn down before the load settles touches nothing', async () => {
    const cancel = dropQueryParamWhenReady('asked');
    cancel();
    await vi.advanceTimersByTimeAsync(2000);
    expect(replaced()).toEqual([]);
  });
  it('an address without the parameter is left alone', async () => {
    window.history.replaceState(null, '', '/app/apps/a1/questions?status=all');
    dropQueryParamWhenReady('asked');
    await vi.advanceTimersByTimeAsync(2000);
    expect(replaced()).toEqual([]);
  });
});
