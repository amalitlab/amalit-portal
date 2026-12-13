// portal#3207: the REAL CommandBar, mounted in real Chromium by scripts/test-command-bar-hint-layout.mjs.
import { mount } from 'svelte';
import CommandBar from '../../components/CommandBar.svelte';

export function mountCommandBar(target: HTMLElement, dark: boolean) {
  mount(CommandBar as never, { target, props: { dark } as never });
}
