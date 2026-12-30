/** portal#3746: the page moves a screen-reader user to its heading when it replaces the page. */
import { afterEach, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import SuspendedAccount from './SuspendedAccount.svelte';

let m: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { m?.unmount(); m = null; });

it('focuses its heading on mount, so the change is announced', async () => {
  m = mountComponent(SuspendedAccount as never, {} as never) as Mounted<Record<string, unknown>>;
  await tick(2);
  const h1 = m.target.querySelector('h1');
  expect(h1).not.toBeNull();
  expect(h1!.getAttribute('tabindex')).toBe('-1');
  expect(document.activeElement).toBe(h1);
});
