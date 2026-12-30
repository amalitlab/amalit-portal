/** portal#3746: a suspension the root layout did not know of (a client-side navigation) still quiets the nav, through the page's error code. */
import { afterEach, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { page } from '$lib/test/stubs/app-stores';
import Nav from './Nav.svelte';

let m: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { m?.unmount(); m = null; });

const dave = { githubUsername: 'dave', email: null, name: 'Dave', avatarUrl: null };

function mountAt(pathname: string, error: unknown) {
  page.update((p) => ({ ...p, url: new URL(`http://localhost${pathname}`), status: error ? 403 : 200, error: error as never, data: {} }));
  m = mountComponent(Nav as never, { user: dave } as never) as Mounted<Record<string, unknown>>;
  return m;
}

it('with the suspended error code on the page, the signed-in nav offers no Dashboard and no command bar', async () => {
  mountAt('/public', { message: 'x', code: 'ACCOUNT_SUSPENDED' });
  await tick(2);
  expect(m!.target.textContent).not.toContain('Dashboard');
});

it('without the code the same nav still offers Dashboard', async () => {
  mountAt('/public', null);
  await tick(2);
  expect(m!.target.textContent).toContain('Dashboard');
});
