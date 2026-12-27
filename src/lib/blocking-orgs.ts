/**
 * The organizations that block deleting an account: the person is the only active OWNER of each while others remain
 * (deleteUser's SOLE_ORG_OWNER refusal, #662). Shared by the self-deletion action on /app/account and the admin's
 * deletion of another account on /app/user/[id] (portal#3646).
 */

/** An org blocking self-deletion: the caller is its sole owner while other
 *  members remain (deleteUser SOLE_ORG_OWNER failure, #662). */
export interface BlockingOrg {
  id: string;
  name: string;
}

/**
 * The key the server puts the blocking organizations under in a SOLE_ORG_OWNER refusal's `extensions`: `organizations`,
 * a list of `{ id, name }` (hadron-server `resolvers.mutation.org.ts` at main 1b0a2d466d; hrn:node:hadronmemory.com:specs:cor:aut:020:03
 * "collected and reported by id and name"). Read only that key: a guessed one could pass another list for the blockers.
 * If the server ever renames it, the page shows no list (and says so) rather than a wrong one: a server gap, not a portal guess.
 */
export const BLOCKING_ORGS_KEY = 'organizations';

/** The blocking organizations of a SOLE_ORG_OWNER refusal, or `[]` when the answer carries none or malformed ones. */
export function extractBlockingOrgs(e: unknown): BlockingOrg[] {
  if (!e || typeof e !== 'object' || !('response' in e)) return [];
  const resp = (e as { response?: { errors?: { extensions?: Record<string, unknown> }[] } }).response;
  const list = resp?.errors?.[0]?.extensions?.[BLOCKING_ORGS_KEY];
  if (!Array.isArray(list)) return [];
  return list
    .filter((o): o is BlockingOrg => !!o && typeof o === 'object' && typeof (o as BlockingOrg).id === 'string' && typeof (o as BlockingOrg).name === 'string')
    .map(({ id, name }) => ({ id, name }));
}
