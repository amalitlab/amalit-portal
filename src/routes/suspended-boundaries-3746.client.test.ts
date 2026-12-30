/** portal#3746: both error boundaries render the suspended page for the code, and keep today's page for anything else. */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { page } from '$lib/test/stubs/app-stores';
import RootError from './+error.svelte';
import AppError from './app/+error.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

function show(Boundary: unknown, error: unknown, status: number) {
  page.update((p) => ({ ...p, url: new URL('http://localhost/app/dashboard'), params: {}, route: { id: null }, status, error: error as never, data: {} }));
  const m = mountComponent(Boundary as never, {} as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m;
}

for (const [name, Boundary] of [['root', RootError], ['app', AppError]] as const) {
  describe(`${name} boundary (#3746)`, () => {
    it('renders the suspended page for the code, and not the generic error card', async () => {
      const m = show(Boundary, { message: 'Your account is suspended on this server', code: 'ACCOUNT_SUSPENDED' }, 403);
      await tick(2);
      expect(m.target.querySelector('[data-testid="suspended-account"]')).not.toBeNull();
      expect(m.target.textContent).not.toMatch(/No access|Please try again|Something went wrong/);
    });

    it('a 403 without the code stays the ordinary error page', async () => {
      const m = show(Boundary, { message: 'Forbidden' }, 403);
      await tick(2);
      expect(m.target.querySelector('[data-testid="suspended-account"]')).toBeNull();
      expect(m.target.textContent).toContain('No access');
    });

    it('a 503 outage keeps today\'s message', async () => {
      const m = show(Boundary, { message: 'Unable to verify your sign-in. Please try again.' }, 503);
      await tick(2);
      expect(m.target.querySelector('[data-testid="suspended-account"]')).toBeNull();
      expect(m.target.textContent).toContain('Unable to verify your sign-in. Please try again.');
    });
  });
}
