/**
 * `{ data, form }` for a mounted page where `form` stays a PLAIN object (portal#3730). `pageProps` and `reactiveProps` hold their values in
 * `$state`, which wraps an object in a proxy, so a component that compares the answer with a copy of it passes there and fails in kit,
 * which hands the action's result over as a plain object. Assign `props.form` to swap the answer, as an enhanced submit does.
 */
export function rawPageProps(data: Record<string, unknown>) {
  let form = $state.raw<unknown>(null);
  return {
    data,
    get form() { return form; },
    set form(next: unknown) { form = next; },
  };
}
