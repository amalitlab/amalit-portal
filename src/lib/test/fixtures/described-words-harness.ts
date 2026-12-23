// portal#3616: the real DescribedWords component, mounted from a module that Vite serves from /src, for
// scripts/test-described-words-layout.mjs. Importing `svelte` here (and not from a path under node_modules/.vite) means the
// page runs on the one Svelte runtime Vite already uses for the component, whatever Vite's cache is called.
import { mount } from 'svelte';
import DescribedWords from '$lib/grants/DescribedWords.svelte';

export function mountDescribedWords(target: HTMLElement, props: { words: string | null; rowLabel?: string }): void {
  mount(DescribedWords, { target, props: { caption: false, explain: false, clamp: true, ...props } });
}
