import type { SignInsView } from '$lib/sign-ins/providers';

/**
 * amalit-portal#3700: where the account page's sign-in list is read from.
 *
 * The server's read (`mySignIns`, amalit-server#9061) is not served yet, and the committed schema snapshot cannot carry a field the
 * server does not have, so the live source answers null: the page then shows no section, as for any switched-off surface. When the
 * read is served the live source gets its one GraphQL document here and nothing else changes.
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

export function signInSource(): SignInSource {
  // Two gates, both must allow it: the build (`import.meta.env.DEV` is false in a production build) and the running process.
  const scenario = import.meta.env.DEV && process.env.NODE_ENV !== 'production' ? stubScenario(process.env.SIGN_IN_STUB) : null;
  return { read: async () => scenario };
}
