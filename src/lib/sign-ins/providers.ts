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
}

/** The three rows, from the server's answer alone. A provider word the portal does not know is dropped. */
export function signInRows(mine: MySignIns): SignInRow[] {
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

export type SignInStep = 'connect' | 'disconnect';

/** The return mark for a fresh sign-in: a fixed pair, so nothing a link carries can name anything else. */
export const reauthToken = (step: SignInStep, provider: SignInProvider): string => `${step}-${provider.toLowerCase()}`;

export function stepFrom(token: string | null | undefined): { step: SignInStep; provider: SignInProvider } | null {
  for (const step of ['connect', 'disconnect'] as const) for (const provider of PROVIDERS) if (token === reauthToken(step, provider)) return { step, provider };
  return null;
}
