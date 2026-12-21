/**
 * Props a test can change after mount, the way a SvelteKit loader re-run changes what a page passes down: assign to the returned object
 * and the mounted component sees the new value. A plain object handed to `mountComponent` is read once and never again (portal#3520).
 */
export function reactiveProps<T extends Record<string, unknown>>(initial: T): T {
  const props = $state(initial);
  return props;
}
