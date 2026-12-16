import { gqlClient } from '$lib/server/api';
import { mapWithConcurrency } from '$lib/server/concurrency';
import { loadOrgDetail } from '$lib/server/org-detail';
import { fetchAllItems } from '$lib/server/paginate';
import { ORG_SYSTEM_MEMORY_IDS_QUERY, SELF_CAN_READ_QUERY } from '$lib/server/queries';

const ACCESS_CHECKS_AT_ONCE = 8;

type Readability = 'readable' | 'unreadable' | 'unknown';

/**
 * #3343 — the server's answer on one memory. Only `canRead: false`, or a
 * NOT_FOUND about the RESOURCE, means "cannot read". Anything else, a
 * NOT_FOUND about the user included, is a check that failed.
 */
async function readability(token: string | null | undefined, userId: string, urn: string): Promise<Readability> {
  try {
    const r = await gqlClient(token).request<{ effectiveAccess: { canRead: boolean } }>(SELF_CAN_READ_QUERY, {
      user: userId,
      resource: urn,
    });
    return r.effectiveAccess.canRead ? 'readable' : 'unreadable';
  } catch (err) {
    const extensions = (err as { response?: { errors?: Array<{ extensions?: Record<string, unknown> }> } } | null)
      ?.response?.errors?.[0]?.extensions;
    if (extensions?.code === 'NOT_FOUND' && extensions.subject === 'resource') return 'unreadable';
    console.error('[org tasks] system memory access check failed:', err);
    return 'unknown';
  }
}

/**
 * #1689 — the memory ids the Task Nodes tab (and its skill export) scope to:
 * the org's ordinary memories (`document` selects `organization { id memories
 * { id } }`) PLUS its system-class memories, which `Organization.memories`
 * omits. These ids are the security boundary for the server's `memoryIds`
 * filters, so callers must still refuse an EMPTY result rather than query
 * with it.
 *
 * #1706 — an App's install memory is class `system` WITH `appId` set, and the
 * system list returns it to its audience, but it belongs to its App, not to
 * the org's task surfaces (R208 /
 * hrn:node:hadronmemory.com:specs:cor:api:060:04, server#1987): every
 * appId-carrying id is left OUT of the set. The server stays permissive on
 * purpose; hadron-server#3069 records why its seams were not taken. An
 * appId-null system memory (the Agent system memory) still joins — that is
 * the #1689 case this helper exists for.
 *
 * #3343 — a system memory the caller cannot read is left out too (the list
 * still names it, and one refusal fails the whole export scope). The server is
 * asked per memory; the portal never infers it from the caller's role.
 *
 * The system list and the access checks are best-effort: if either fails the
 * other memories still list, and `systemFailed` lets the page say the listing
 * may be incomplete instead of silently dropping role-agent tasks again.
 */
export async function orgTaskMemoryIds(
  token: string | null | undefined,
  userId: string | null | undefined,
  orgRef: string,
  document: string,
): Promise<{ ids: string[]; org: { id: string; name?: string | null } | null; systemFailed: boolean }> {
  const org = await loadOrgDetail<{ id: string; name?: string | null; memories?: Array<{ id: string }> | null } | null>(
    token,
    orgRef,
    document,
  );
  const ids = (org?.memories ?? []).map((m) => m.id);
  if (!org?.id) return { ids, org: null, systemFailed: false };

  let systemFailed = false;
  try {
    const system = await fetchAllItems<{ id: string; appId: string | null; urn: string }>(
      gqlClient(token),
      ORG_SYSTEM_MEMORY_IDS_QUERY,
      'memories',
      { orgRef: org.id },
    );
    // #3365: keyed by id, so a row repeated by page overlap is checked and kept once.
    const candidates = [...new Map(system.filter((m) => !m.appId && !ids.includes(m.id)).map((m) => [m.id, m])).values()];
    if (!userId) {
      systemFailed = candidates.length > 0;
    } else {
      const answers = await mapWithConcurrency(candidates, ACCESS_CHECKS_AT_ONCE, (m) => readability(token, userId, m.urn));
      candidates.forEach((m, i) => {
        if (answers[i] === 'readable') ids.push(m.id);
        else if (answers[i] === 'unknown') systemFailed = true;
      });
    }
  } catch (err) {
    console.error('[org tasks] system memory ids failed:', err);
    systemFailed = true;
  }
  return { ids, org, systemFailed };
}
