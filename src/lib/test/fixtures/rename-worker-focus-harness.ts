/**
 * portal#3385: mounts the real RenameWorker control for scripts/test-rename-worker-focus.mjs.
 * `$app/forms` is the app-forms-browser.ts replica (a real fetch round trip); the driver answers the
 * two POSTs with page.route. No backend.
 */
import { mount, unmount } from 'svelte';
import RenameWorker from '../../../routes/app/workers/[id]/RenameWorker.svelte';

declare global {
  interface Window { __mountRename: () => { unmount: () => void } }
}

window.__mountRename = () => {
  const target = document.createElement('div');
  target.className = 'p-4';
  document.body.appendChild(target);
  const app = mount(RenameWorker as never, { target, props: { worker: { name: 'Dara', urn: 'hrn:worker:acme.com:team:dara' }, workerKey: 'w-1' } as never });
  return { unmount: () => { void unmount(app); target.remove(); } };
};

export {};
