// #3770: mounts a real DataTable (TableFrame + ViewTabs) for scripts/test-table-view-toggle-layout.mjs.
import { flushSync, mount, unmount } from 'svelte';
import DialogTableHarness from '../DialogTableHarness.svelte';

export function mountTableWithView(target: HTMLElement): () => void {
  const app = mount(DialogTableHarness, { target, props: {} as never });
  flushSync();
  return () => unmount(app);
}
