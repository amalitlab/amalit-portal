/**
 * portal#3668: mounts the real App grants page over four rows (two pending, one revoked, one approved by the viewer) for
 * scripts/test-grants-filters.mjs. Same shape as cast-submit-focus-harness.ts: no backend, `$app/*` rewritten to the stubs.
 */
import { hydrate, mount, unmount } from 'svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from '../../../routes/app/apps/[appId]/grants/Page.harness.svelte';
import { grantsFilterData } from './grants-filters-data';

declare global {
  interface Window {
    __mountGrantsPage: () => { unmount: () => void };
    __hydrateGrantsPage: (html: string) => { unmount: () => void };
  }
}

const mountPoint = () => {
  const target = document.createElement('div');
  target.className = 'p-4';
  document.body.appendChild(target);
  return target;
};
const stubRoute = () => {
  setStubPage('https://example.test/app/apps/app-example/grants', { appId: 'app-example' });
  window.history.replaceState({}, '', '/app/apps/app-example/grants');
};

window.__mountGrantsPage = () => {
  stubRoute();
  const target = mountPoint();
  const app = mount(Page as never, { target, props: { data: grantsFilterData(), form: null } as never });
  return { unmount: () => { void unmount(app); target.remove(); } };
};

// SvelteKit server-renders the page and hydrates it: the same markup, taken over in place.
window.__hydrateGrantsPage = (html: string) => {
  stubRoute();
  const target = mountPoint();
  // The server render's own markup (trusted, ours), parsed without running anything; the page then takes it over in place.
  target.replaceChildren(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
  const app = hydrate(Page as never, { target, props: { data: grantsFilterData(), form: null } as never });
  return { unmount: () => { void unmount(app); target.remove(); } };
};

export {};
