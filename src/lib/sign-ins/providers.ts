import { t } from '$lib/i18n/t';

/** amalit-portal#3700 (epic amalit-server#9060, S1 amalit-server#9061): the providers a person can sign in with. */
export type SignInProvider = 'GOOGLE' | 'APPLE' | 'GITHUB';

/** The fixed order the list shows, whatever order the server answers in. */
export const PROVIDERS: readonly SignInProvider[] = ['GOOGLE', 'APPLE', 'GITHUB'];

/** One connected sign-in, as `mySignIns { signIns { … } }` gives it. */
export interface MySignIn {
  provider: SignInProvider;
  /** null means "before dates were kept", never today's date. */
  addedAt: string | null;
  /** Another way to sign in remains. The server decides; the portal never counts providers. */
  canDisconnect: boolean;
  disconnectBlockedReason: string | null;
}

/** `mySignIns`: the signed-in person's own sign-ins and nobody else's. */
export interface MySignIns {
  signIns: MySignIn[];
  /** An address on the account is a way in (the address itself is never returned). */
  hasEmail: boolean;
  /** The providers the server can connect now; GitHub is absent until its leg exists. */
  connectable: SignInProvider[];
}

export const parseProvider = (v: unknown): SignInProvider | null => (PROVIDERS as readonly unknown[]).includes(v) ? (v as SignInProvider) : null;

export const providerLabel = (p: SignInProvider): string =>
  p === 'GOOGLE' ? t('account.sign-ins.provider.google', 'Google') : p === 'APPLE' ? t('account.sign-ins.provider.apple', 'Apple') : t('account.sign-ins.provider.github', 'GitHub');

export interface SignInRow {
  provider: SignInProvider;
  connected: boolean;
  addedAt: string | null;
  canDisconnect: boolean;
  blockedReason: string | null;
  canConnect: boolean;
  /** The server page links, null when the server publishes no address (or the person cannot use it). Set by `signInRows` when given the account id. */
  connectLink: string | null;
  disconnectLink: string | null;
}

/** The three rows, from the server's answer alone. A provider word the portal does not know is dropped. */
export function signInRows(mine: SignInsView, accountId: string | null = null): SignInRow[] {
  const connected = new Map<SignInProvider, MySignIn>();
  for (const s of mine.signIns ?? []) { const p = parseProvider(s.provider); if (p) connected.set(p, s); }
  const connectable = new Set((mine.connectable ?? []).map(parseProvider).filter((p): p is SignInProvider => p !== null));
  return PROVIDERS.map((provider) => {
    const s = connected.get(provider);
    return {
      provider,
      connected: !!s,
      addedAt: s?.addedAt ?? null,
      canDisconnect: !!s && s.canDisconnect === true,
      blockedReason: s && !s.canDisconnect ? (s.disconnectBlockedReason ?? null) : null,
      canConnect: !s && connectable.has(provider),
      // Connect only where the server lists the provider as connectable and published its page; Disconnect for a connected provider the
      // server lets go, from its own address and never from `connectable`.
      connectLink: !s && connectable.has(provider) ? signInLink(mine.pages?.connect?.[provider], accountId) : null,
      disconnectLink: s && s.canDisconnect === true ? signInLink(mine.pages?.disconnect?.[provider], accountId) : null,
    };
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Added 2 Nov 2026" (UTC), or the plain words for a sign-in with no date. An unreadable date is no date, never today. */
export function addedText(addedAt: string | null | undefined): string {
  const ms = addedAt ? Date.parse(addedAt) : NaN;
  if (Number.isNaN(ms)) return t('account.sign-ins.added-before', 'Added before dates were kept');
  const d = new Date(ms);
  return t('account.sign-ins.added', 'Added {date}', { date: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` });
}

/** The server page addresses `serverInfo` publishes (ruling A, amalit-server#9061 item 1a): one per provider and step. A Disconnect
 *  address is published for every provider whose page is served, whether or not it is in `connectable`. */
export interface SignInPages {
  connect: Partial<Record<SignInProvider, string>>;
  disconnect: Partial<Record<SignInProvider, string>>;
}

/** What the account page shows: the person's own sign-ins and the page addresses. */
export type SignInsView = MySignIns & { pages?: SignInPages };

/**
 * The link to a server page: the published address with the two parameters the portal adds. `account` is the id of the account the
 * page is showing, only a check the server page makes against the account the fresh sign-in made, never a choice of account;
 * `return=account` is the fixed target the server sends the person back to. The portal builds no other part of the address, and an
 * address that is absent, relative or not http(s) is no link.
 */
export function signInLink(address: string | null | undefined, accountId: string | null | undefined): string | null {
  if (!address || !accountId) return null;
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.searchParams.set('account', accountId);
  u.searchParams.set('return', 'account');
  return u.toString();
}

/**
 * The results a server page sends back with `return=account` (amalit-server#9073, Return and Results; `SignInPageResult` in the server's
 * `signInLinkRoutes.ts`). A closed set, spelled as the server spells it: nothing else is ever shown.
 */
export const RESULT_CODES = ['connected', 'disconnected', 'account_mismatch', 'fresh_sign_in_required', 'not_connected', 'last_way_in', 'already_connected', 'provider_account_taken', 'failed'] as const;
export type SignInResult = (typeof RESULT_CODES)[number] | 'unknown';

/** The query value the server page returns the result in (capital I), and the one naming the provider (lower case). */
export const RESULT_PARAM = 'signIn';
export const PROVIDER_PARAM = 'provider';

/** The provider the server page names, read into the portal's word; anything but apple, google or github is none. */
export function providerFrom(value: string | null | undefined): SignInProvider | null {
  return value === 'apple' || value === 'google' || value === 'github' ? (value.toUpperCase() as SignInProvider) : null;
}

/** null when no result came back; a code in the set; otherwise "unknown", so no raw value is ever carried to the page. */
export function resultFrom(value: string | null | undefined): SignInResult | null {
  if (value === null || value === undefined) return null;
  return (RESULT_CODES as readonly string[]).includes(value) ? (value as SignInResult) : 'unknown';
}

/** Results that are a success or a plain "nothing changed" (already as asked), not a refusal. */
export const isPlainResult = (code: SignInResult): boolean => code === 'connected' || code === 'disconnected' || code === 'not_connected' || code === 'already_connected';

export function resultText(code: SignInResult, provider: SignInProvider | null): string {
  switch (code) {
    case 'connected': return provider
      ? t('account.sign-ins.result.connected-named', '{provider} now signs in to your account.', { provider: providerLabel(provider) })
      : t('account.sign-ins.result.connected', 'The sign-in is connected.');
    case 'disconnected': return provider
      ? t('account.sign-ins.result.disconnected-named', '{provider} no longer signs in to your account.', { provider: providerLabel(provider) })
      : t('account.sign-ins.result.disconnected', 'The sign-in is disconnected.');
    // The server names the provider with the code; without one the wording stands without a name.
    case 'provider_account_taken': return provider
      ? t('account.sign-ins.result.taken-named', 'This {provider} account already signs in to another {brand} account. Sign in with it and delete that account, or disconnect {provider} there, then add it here.', { provider: providerLabel(provider) })
      : t('account.sign-ins.result.taken', 'That account already signs in to another {brand} account. Sign in with it and delete that account, or disconnect it there, then add it here.');
    case 'fresh_sign_in_required': return t('account.sign-ins.result.expired', 'Your sign-in for this step expired or was already used. Start the step again.');
    case 'last_way_in': return t('account.sign-ins.result.last-way', 'That provider is the only way to sign in to this account, so it was not disconnected.');
    case 'account_mismatch': return t('account.sign-ins.result.mismatch', 'That sign-in was for a different account, so nothing changed.');
    case 'not_connected': return t('account.sign-ins.result.not-connected', 'That provider is not connected to this account, so nothing changed.');
    case 'already_connected': return t('account.sign-ins.result.already-connected', 'That provider is already connected to this account, so nothing changed.');
    case 'failed': return t('account.sign-ins.result.failed', 'Something went wrong on our side. Check the list below before you try again.');
    default: return t('account.sign-ins.result.generic', 'That did not finish, and nothing changed. Try again.');
  }
}

/** Initial column widths (px) of the list. The account page's column is about 512 px wide, and a table wider than it hides the action
 *  behind a sideways scroll (QA, amalit-portal#3701), so the three together stay under {@link MAX_TABLE_WIDTH}. */
export const COLUMN_WIDTHS = { provider: 110, status: 160, action: 200 } as const;
export const MAX_TABLE_WIDTH = 480;
