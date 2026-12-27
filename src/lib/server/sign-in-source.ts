import type { MySignIns } from '$lib/sign-ins/providers';

/**
 * amalit-portal#3700: where the account page's sign-in list is read from.
 *
 * The server's read (`mySignIns`, amalit-server#9061) is not served yet, and the committed schema snapshot cannot carry a field the
 * server does not have, so the live source answers null: the page then shows no section, as for any switched-off surface. When the
 * read is served the live source gets its one GraphQL document here and nothing else changes.
 *
 * A stub answers in development only, chosen by `SIGN_IN_STUB` (a scenario name), so the section can be driven and photographed in
 * every state without a server. It is never reachable in a production build.
 */
export interface SignInSource {
  read(token: string | null): Promise<MySignIns | null>;
}

const GOOGLE = { provider: 'GOOGLE', addedAt: '2026-11-02T10:00:00Z', canDisconnect: true, disconnectBlockedReason: null } as const;

export const STUB_SCENARIOS: Record<string, MySignIns> = {
  // Google connected with an email on the account; Apple can be connected; GitHub is not offered yet.
  list: { signIns: [GOOGLE], hasEmail: true, connectable: ['APPLE'] },
  // Two connected, one without a date, and GitHub offered.
  many: {
    signIns: [GOOGLE, { provider: 'APPLE', addedAt: null, canDisconnect: true, disconnectBlockedReason: null }],
    hasEmail: true,
    connectable: ['GITHUB'],
  },
  // The only way in: Disconnect is disabled with the server's reason.
  'last-way': {
    signIns: [{ ...GOOGLE, canDisconnect: false, disconnectBlockedReason: 'It is the only way to sign in to this account. Add an email address or connect another provider first.' }],
    hasEmail: false,
    connectable: ['APPLE', 'GITHUB'],
  },
};

export function stubScenario(name: string | undefined): MySignIns | null {
  return name ? (STUB_SCENARIOS[name] ?? null) : null;
}

export function signInSource(): SignInSource {
  // A production build never reads the variable: NODE_ENV is fixed at build time by the adapter.
  const scenario = process.env.NODE_ENV !== 'production' ? stubScenario(process.env.SIGN_IN_STUB) : null;
  return { read: async () => scenario };
}
