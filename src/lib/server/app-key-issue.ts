import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { APP_KEY_ISSUE_APP_QUERY, APP_KEY_OWN_RIGHT_QUERY } from '$lib/server/queries';
import { appKeyRefusal } from '$lib/server/app-key-refusal';
import { APP_KEY_PLATFORM_ROLE_ONLY } from '$lib/app-key-copy';

/**
 * portal#3413 (hadron-server#7044, hrn:node:hadronmemory.com:specs:cor:acl:010:01,
 * "An admin never lets themselves in"): on an ORGANIZATION's App the platform role lists and revokes keys but
 * creates none. portal#3512 (hadron-server#6669): the same on a PERSON's App, where `key-issue` is not among the
 * platform role's acts either. `platform-only` is a viewer with that role and no right of their
 * own (org ADMIN / OWNER, the App's owner, or an owner-role App member). A failed read is
 * `unknown`, so the controls stay and the server answers. Display and wording
 * only: the server is the gate. Never throws; logs no server text.
 */
export type KeyIssueRead = 'platform-only' | 'own' | 'unknown';

type Viewer = { id?: string | null; roles?: readonly string[] | null } | null | undefined;

const holdsPlatformRole = (viewer: Viewer) => !!viewer?.roles?.some((r) => r === 'ADMIN' || r === 'OWNER');

type Grant = { source: string; role: string };

/**
 * A right of the viewer's own to create keys: an org ADMIN / OWNER, or an owner-role App member, and, on a PERSON's App
 * only, the App's owner (`PRINCIPAL_GRANT`; effectiveAccess reports it nowhere else). Any other grant is not one, so
 * the platform role then stands alone and the controls are withheld, which the server's refusal agrees with.
 */
const isOwnRight = (g: Grant, orgApp: boolean) =>
  (g.source === 'ORG_ROLE' && (g.role === 'ADMIN' || g.role === 'OWNER')) ||
  (g.source === 'APP_MEMBER' && g.role === 'owner') ||
  (!orgApp && g.source === 'PRINCIPAL_GRANT' && g.role === 'owner');

/** null: the question doesn't arise (no platform role, or no App urn to ask about), so nothing is read. */
export async function loadKeyIssue(
  client: GraphQLClient,
  viewer: Viewer,
  app: { urn?: string | null; organizationId?: string | null },
): Promise<KeyIssueRead | null> {
  if (!viewer?.id || !holdsPlatformRole(viewer) || !app.urn) return null;
  try {
    const r = await client.request<{ effectiveAccess: { grants: { source: string; role: string }[] } }>(
      APP_KEY_OWN_RIGHT_QUERY,
      { user: viewer.id, resource: app.urn },
    );
    const grants = r.effectiveAccess.grants;
    const own = grants.some((g) => isOwnRight(g, !!app.organizationId));
    return !own && grants.some((g) => g.source === 'PLATFORM_ROLE') ? 'platform-only' : 'own';
  } catch (e) {
    console.warn(`[app-keys] own-right read for ${app.urn} failed (${extractGqlErrorCode(e) ?? 'transport'})`);
    return 'unknown';
  }
}

/** A refused key CREATION: as {@link appKeyRefusal}, except that a platform-only viewer is told what they may do. */
export async function appKeyCreateRefusal(
  e: unknown,
  fallback: string,
  { client, viewer, appRef }: { client: GraphQLClient; viewer: Viewer; appRef: string },
): Promise<ReturnType<typeof appKeyRefusal>> {
  const refusal = appKeyRefusal(e, fallback);
  if (extractGqlErrorCode(e) !== 'FORBIDDEN' || !holdsPlatformRole(viewer)) return refusal;
  const app = await client
    .request<{ app: { urn: string | null; organizationId: string | null; organization: { name: string } | null } | null }>(
      APP_KEY_ISSUE_APP_QUERY,
      { ref: appRef },
    )
    .then((r) => r.app)
    .catch(() => null);
  if (!app || (await loadKeyIssue(client, viewer, app)) !== 'platform-only') return refusal;
  return { status: refusal.status, text: APP_KEY_PLATFORM_ROLE_ONLY(app.organization?.name ?? null) };
}
