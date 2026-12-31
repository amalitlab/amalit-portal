/**
 * portal#3755: the one shared client helper. A same-origin fetch answered 403 with the suspended marker takes the person to
 * /app/suspended, once; the caller still gets its response. Anything else passes through untouched.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { captureUnhandledRejections } from '$lib/test/mountComponent';
import { SUSPENDED_HEADER, installSuspendedFetchGuard } from './suspended-fetch';

let uninstall: (() => void) | null = null;
beforeEach(() => resetNavigationCalls());
afterEach(() => {
  uninstall?.();
  uninstall = null;
  window.history.replaceState({}, '', '/');
});

function install(answer: () => Response) {
  const win = { fetch: (async () => answer()) as typeof fetch } as Pick<Window, 'fetch'>;
  uninstall = installSuspendedFetchGuard(win);
  return win;
}
const suspended = () => new Response('{}', { status: 403, headers: { [SUSPENDED_HEADER]: '1' } });

it('a marked 403 goes to /app/suspended, and the caller still gets the response', async () => {
  const win = install(suspended);
  const res = await win.fetch('/api/nodes/edges');
  expect(res.status).toBe(403);
  expect(navigationCalls.filter((c) => c.fn === 'goto').map((c) => c.args[0])).toEqual(['/app/suspended']);
});

it('twice in a row navigates once', async () => {
  navigationHooks.onGoto = () => new Promise<void>(() => {});
  const win = install(suspended);
  await win.fetch('/api/a');
  await win.fetch('/api/b');
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(1);
});

it('a later refusal navigates again once the first navigation has finished and the person is not on the suspended page', async () => {
  const win = install(suspended);
  await win.fetch('/api/a');
  await new Promise((r) => setTimeout(r, 0));
  await win.fetch('/api/b');
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(2);
});

it('a refusal while the navigation is still in flight does not start a second one', async () => {
  let finish!: () => void;
  navigationHooks.onGoto = () => new Promise<void>((r) => (finish = r));
  const win = install(suspended);
  await win.fetch('/api/a');
  await win.fetch('/api/b');
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(1);
  finish();
});

it('a plain 403, a marked 200 and a 500 do not navigate', async () => {
  for (const make of [() => new Response('{}', { status: 403 }), () => new Response('{}', { status: 200, headers: { [SUSPENDED_HEADER]: '1' } }), () => new Response('{}', { status: 500 })]) {
    const win = install(make);
    await win.fetch('/api/x');
    uninstall?.();
  }
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(0);
});

it('uninstalling restores the original fetch', async () => {
  const win = install(suspended);
  const patched = win.fetch;
  uninstall?.();
  uninstall = null;
  expect(win.fetch).not.toBe(patched);
});

it('a refusal while the person is already on /app/suspended starts no navigation (#3759)', async () => {
  window.history.replaceState({}, '', '/app/suspended');
  const win = install(suspended);
  const res = await win.fetch('/api/a');
  expect(res.status).toBe(403);
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(0);
});

it('a navigation that rejects is not an unhandled rejection, and the next refusal navigates again (#3759)', async () => {
  navigationHooks.onGoto = () => Promise.reject(new Error('navigation failed'));
  const win = install(suspended);
  const unhandled = await captureUnhandledRejections(async () => {
    await win.fetch('/api/a');
    await new Promise((r) => setTimeout(r, 20));
  });
  expect(unhandled).toEqual([]);
  // The pending flag was reset by the .finally that still runs after the .catch.
  navigationHooks.onGoto = undefined;
  await win.fetch('/api/b');
  expect(navigationCalls.filter((c) => c.fn === 'goto')).toHaveLength(2);
});
