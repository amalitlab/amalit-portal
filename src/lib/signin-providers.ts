/**
 * portal#3457 — the client-safe half of the sign-in provider choice (the reader
 * is `$lib/server/signin-providers`; this file holds only what pages share).
 */
export type SignInProviders = { google: boolean; apple: boolean; github: boolean };

/** Whether any provider button shows (`among` limits it to the buttons a page has), so a page can drop the "or" divider above its email form. */
export function hasAnyProvider(
  p: SignInProviders,
  among: ReadonlyArray<keyof SignInProviders> = ['google', 'apple', 'github'],
): boolean {
  return among.some((k) => p[k]);
}

const NAMES = { google: 'Google', apple: 'Apple', github: 'GitHub' } as const;

/** Display names of the offered providers, in button order; `among` limits it to the buttons a page has. */
export function offeredProviderNames(
  p: SignInProviders,
  among: ReadonlyArray<keyof SignInProviders> = ['google', 'apple', 'github'],
): Array<(typeof NAMES)[keyof SignInProviders]> {
  return among.filter((k) => p[k]).map((k) => NAMES[k]);
}
