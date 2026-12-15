/**
 * Reactive `{ data, form }` for a mounted page (#3307). After an enhanced submit kit hands the
 * action's result back to the page as its `form` prop; a test does the same by assigning it here,
 * on the page that is already mounted.
 */
export function pageProps(data: Record<string, unknown>) {
  const props = $state<{ data: Record<string, unknown>; form: unknown }>({ data, form: null });
  return props;
}
