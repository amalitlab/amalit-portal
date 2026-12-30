/** portal#3746: a suspension the root layout did not know of (a client-side navigation) still quiets the nav, through the page's error code. */
import { afterEach, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { page } from '$lib/test/stubs/app-stores';
import Nav from './Nav.svelte';

let m: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { m?.unmount(); m = null; });

const dave = { githubUsername: 'dave', email: null, name: 'Dave', avatarUrl: null };

function mountAt(pathname: string, error: unknown, data: Record<string, unknown> = { suspended: true }) {
  page.update((p) => ({ ...p, url: new URL(`http://localhost${pathname}`), status: error ? 403 : 200, error: error as never, data }));
  m = mountComponent(Nav as never, { user: dave } as never) as Mounted<Record<string, unknown>>;
  return m;
}

it('with the suspended error code on the page, the signed-in nav offers no Dashboard and no command bar', async () => {
  mountAt('/public', { message: 'x', code: 'ACCOUNT_SUSPENDED' });
  await tick(2);
  expect(m!.target.textContent).not.toContain('Dashboard');
});

it('on an app route the command bar is gone with the code, and present without it (control)', async () => {
  mountAt('/app/dashboard', { message: 'x', code: 'ACCOUNT_SUSPENDED' });
  await tick(2);
  const without = m!.target.querySelectorAll('[role="combobox"]').length;
  m!.unmount(); m = null;
  mountAt('/app/dashboard', null);
  await tick(2);
  const withIt = m!.target.querySelectorAll('[role="combobox"]').length;
  expect(without).toBe(0);
  expect(withIt).toBeGreaterThan(0);
});

it('without the code the same nav still offers Dashboard', async () => {
  mountAt('/public', null);
  await tick(2);
  expect(m!.target.textContent).toContain('Dashboard');
});

const signOuts = () => m!.target.querySelectorAll('a[href="/auth/signout"]').length;

it('suspended on another error page (a 404): the nav carries the one Sign out', async () => {
  page.update((p) => ({ ...p, url: new URL('http://localhost/nowhere'), status: 404, error: { message: 'Not found' } as never, data: { suspended: true } }));
  m = mountComponent(Nav as never, { user: null, suspended: true } as never) as Mounted<Record<string, unknown>>;
  await tick(2);
  expect(signOuts()).toBe(1);
});

it('suspended with the code on the page: the nav carries none (the page has its own)', async () => {
  page.update((p) => ({ ...p, url: new URL('http://localhost/app/dashboard'), status: 403, error: { message: 'x', code: 'ACCOUNT_SUSPENDED' } as never, data: { suspended: true } }));
  m = mountComponent(Nav as never, { user: null, suspended: true } as never) as Mounted<Record<string, unknown>>;
  await tick(2);
  expect(signOuts()).toBe(0);
});

it('the page data does not decide it: the code on the page keeps the nav quiet with suspended false and true alike', async () => {
  for (const data of [{ suspended: false }, { suspended: true }]) {
    page.update((p) => ({ ...p, url: new URL('http://localhost/app/dashboard'), status: 403, error: { message: 'x', code: 'ACCOUNT_SUSPENDED' } as never, data }));
    m = mountComponent(Nav as never, { user: null, suspended: true } as never) as Mounted<Record<string, unknown>>;
    await tick(2);
    expect(signOuts()).toBe(0);
    m.unmount(); m = null;
  }
});
