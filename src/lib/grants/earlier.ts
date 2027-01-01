/**
 * The App grants given before the fold (hadron-portal#3031 acceptance 3; hadron-server#7219).
 *
 * Before hadron-server#6159 a person could give a worker three named App grants. `workers.staff` and `app.members` moved to
 * the signed `Grant`, and the older record no longer names either: the served `AppGrantName` enum holds `ticker.subscribe-workers`
 * alone (hadron-server#8300; hrn:node:hadronmemory.com:specs:cor:acl:140:13 and :02). A name outside that enum is a validation error on the whole request,
 * so the list below is the enum's and nothing else (hadron-portal#3660; earlier-grants-3660.test.ts reads it against the schema).
 * The rows already given stay on the server as `AppGrant` rows and stay revocable
 * (Proposed in hrn:node:hadronmemory.com:specs:cor:agt:080:24). They are never shown as a `Grant`: they carry no signer, no
 * reason and no expiry. Only `revokedAt` tells a live row from a revoked one, so this module has no "active" or "allows" and the
 * page must not invent one.
 */
export type EarlierGrantName = 'TICKER_SUBSCRIBE_WORKERS';

export const EARLIER_GRANT_NAMES: readonly EarlierGrantName[] = ['TICKER_SUBSCRIBE_WORKERS'];

type Holder = { id: string; name: string; urn: string | null };

export type EarlierGrant = {
  id: string;
  name: EarlierGrantName;
  grantedAt: string;
  revokedAt: string | null;
  /** portal#3797: the worker is shown by `displayName`, which is never null (`Worker.name` is, for a nameless Worker). */
  worker: Holder & { displayName: string; agent: Holder | null };
};

export type EarlierGrantPage = { items: EarlierGrant[]; total: number };

/** The most rows one read returns (the server clamps `limit` to 200); the loader reads further pages by `offset`. */
export const EARLIER_GRANTS_LIMIT = 200;
/** A hard stop for the paging, so a runaway total cannot hold the page load. The page says so when `total` is larger. */
export const EARLIER_GRANTS_MAX = 2000;

export const isEarlierGrantName = (v: unknown): v is EarlierGrantName =>
  typeof v === 'string' && (EARLIER_GRANT_NAMES as readonly string[]).includes(v);

/** The action name a person knows the grant by. */
export const EARLIER_GRANT_LABEL: Record<EarlierGrantName, string> = {
  TICKER_SUBSCRIBE_WORKERS: 'ticker.subscribe-workers',
};

/** A holder with no Agent (a worker that belongs to none) sorts after every Agent. */
export const NO_AGENT = '';

/**
 * Listed under the Agent that holds them: grouped by Agent (named Agents A to Z, ties on the Agent's id, rows without one last), the server's
 * newest-first order kept inside each group. The sort is stable, so nothing else reorders.
 */
export function earlierGrantsByAgent(items: readonly EarlierGrant[]): EarlierGrant[] {
  const key = (g: EarlierGrant) => g.worker.agent?.name ?? NO_AGENT;
  return [...items].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    if (ka === kb) {
      // Two Agents with one name stay apart: tie on the Agent id so each keeps its rows together.
      const ia = a.worker.agent?.id ?? '';
      const ib = b.worker.agent?.id ?? '';
      return ia === ib ? 0 : ia < ib ? -1 : 1;
    }
    if (ka === NO_AGENT) return 1;
    if (kb === NO_AGENT) return -1;
    return ka.localeCompare(kb);
  });
}
