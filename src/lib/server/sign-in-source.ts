import { gqlClient } from '$lib/server/api';
import { MY_SIGN_INS_QUERY } from '$lib/server/queries';
import { parseProvider, type SignInPages, type SignInProvider, type SignInsView } from '$lib/sign-ins/providers';

/**
 * amalit-portal#3700, #3702: where the account page's sign-in list is read from.
 *
 * The live source asks the server once, as the signed-in person, for `mySignIns` and the page addresses in `serverInfo.signInPages`
 * (amalit-server#9061, #9073) and maps them to the view. A failed read rejects, and the loader logs it and shows no section.
 *
 * A stub answers in development only (a development build and a non-production process), chosen by `SIGN_IN_STUB` (a scenario name), so the section can be driven and photographed in
 * every state without a server. It is never reachable in a production build.
 */
export interface SignInSource {
  read(token: string | null): Promise<SignInsView | null>;
}

// Where a server page would be. The stub points at the dev server's origin so a click goes somewhere real; no page is served there.
const P = 'http://localhost:4000/stub-pages';
const pages = (connect: string[], disconnect: string[]) => ({
  connect: Object.fromEntries(connect.map((p) => [p, `${P}/connect-${p.toLowerCase()}`])),
  disconnect: Object.fromEntries(disconnect.map((p) => [p, `${P}/disconnect-${p.toLowerCase()}`])),
}) as NonNullable<SignInsView['pages']>;

const GOOGLE = { provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null } as const;

export const STUB_SCENARIOS: Record<string, SignInsView> = {
  // Google connected with an email on the account; Apple can be connected; GitHub is not offered yet.
  list: { signIns: [GOOGLE], hasEmail: true, connectable: ['APPLE'], pages: pages(['APPLE'], ['GOOGLE']) },
  // Two connected, one without a date, and GitHub offered.
  many: {
    signIns: [GOOGLE, { provider: 'APPLE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }],
    hasEmail: true,
    connectable: ['GITHUB'],
    pages: pages(['GITHUB'], ['GOOGLE', 'APPLE']),
  },
  // The only way in: Disconnect is disabled with the server's reason.
  'last-way': {
    signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: 'It is the only way to sign in to this account. Add an email address or connect another provider first.' }],
    hasEmail: false,
    connectable: ['APPLE', 'GITHUB'],
    pages: pages(['APPLE', 'GITHUB'], ['GOOGLE']),
  },
  // A connected provider that cannot be connected now (GitHub before its connect leg) still shows Disconnect.
  'github-connected': {
    signIns: [{ provider: 'GITHUB', addedAt: '2026-10-01T08:00:00Z', canDisconnect: true, disconnectBlockedReason: null }],
    hasEmail: true,
    connectable: ['GOOGLE'],
    pages: pages(['GOOGLE'], ['GITHUB']),
  },
};

export function stubScenario(name: string | undefined): SignInsView | null {
  return name ? (STUB_SCENARIOS[name] ?? null) : null;
}

interface MySignInsAnswer {
  mySignIns: { signIns: SignInsView['signIns']; hasEmail: boolean; connectable: string[] };
  serverInfo: { signInPages: Array<{ provider: string; connectUrl: string | null; disconnectUrl: string | null }> };
}

/** The server's answer as the page's view: a provider word the portal does not know is dropped; connect only where an address came with it. */
export function toView(a: MySignInsAnswer): SignInsView {
  const pages: SignInPages = { connect: {}, disconnect: {} };
  for (const page of a.serverInfo?.signInPages ?? []) {
    const provider = parseProvider(page.provider);
    if (!provider) continue;
    if (page.connectUrl) pages.connect[provider] = page.connectUrl;
    if (page.disconnectUrl) pages.disconnect[provider] = page.disconnectUrl;
  }
  const mine = a.mySignIns ?? { signIns: [], hasEmail: false, connectable: [] };
  return {
    signIns: (mine.signIns ?? []).flatMap((s) => { const provider = parseProvider(s.provider); return provider ? [{ ...s, provider }] : []; }),
    hasEmail: mine.hasEmail === true,
    connectable: (mine.connectable ?? []).map(parseProvider).filter((p): p is SignInProvider => p !== null),
    pages,
  };
}

const live: SignInSource = {
  read: async (token) => {
    if (!token) return null;
    return toView(await gqlClient(token).request<MySignInsAnswer>(MY_SIGN_INS_QUERY));
  },
};

export function signInSource(): SignInSource {
  // Two gates, both must allow it: the build (`import.meta.env.DEV` is false in a production build) and the running process.
  const scenario = import.meta.env.DEV && process.env.NODE_ENV !== 'production' ? stubScenario(process.env.SIGN_IN_STUB) : null;
  return scenario ? { read: async () => scenario } : live;
}
