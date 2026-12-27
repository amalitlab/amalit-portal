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
 * Pull the blocking-org list out of a SOLE_ORG_OWNER GraphQL error's
 * extensions. The server contract guarantees a list of `{ id, name }` orgs in
 * extensions but doesn't pin the key name, so scan the known candidates first
 * and fall back to the first array of org-shaped entries.
 */
export function extractBlockingOrgs(e: unknown): BlockingOrg[] {
  if (!e || typeof e !== 'object' || !('response' in e)) return [];
  const resp = (e as { response?: { errors?: { extensions?: Record<string, unknown> }[] } }).response;
  const extensions = resp?.errors?.[0]?.extensions;
  if (!extensions) return [];
  const isOrgList = (v: unknown): v is BlockingOrg[] =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.every(
      (o) => !!o && typeof o === 'object'
        && typeof (o as BlockingOrg).id === 'string'
        && typeof (o as BlockingOrg).name === 'string',
    );
  for (const key of ['orgs', 'blockingOrgs', 'organizations']) {
    if (isOrgList(extensions[key])) return (extensions[key] as BlockingOrg[]).map(({ id, name }) => ({ id, name }));
  }
  const fallback = Object.values(extensions).find(isOrgList);
  return fallback ? fallback.map(({ id, name }) => ({ id, name })) : [];
}
