import { mount } from 'svelte';
import Harness from '$lib/test/DataTableFocusHarness.svelte';

/** portal#3386: see scripts/test-data-table-focus-layout.mjs. */
export function mountFocus(target: HTMLElement, props: { stickyStartColumn?: string; stickyEndColumn?: string; wide?: boolean; sortButtons?: boolean }) {
  return mount(Harness, { target, props });
}
