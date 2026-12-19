import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import type { HostWorkerPage, HostWorkersRead } from '$lib/host-workers/types';

/**
 * portal#3323 — the App's workers and the hosts each is placed on or listed by (hadron-server#6367). The server joins
 * placements and registrations; the portal shows them and derives nothing. A refusal is `refused` (a missing App and
 * one the reader cannot see read the same) and an outage is `failed`; neither is ever an empty page, so "no workers"
 * is only said for a reader the server answered for. Never throws and carries no server text.
 */

// A static document: the GraphQL validator reads it, so no `${}` inside the gql.
export const HOST_WORKER_VIEW_QUERY = /* GraphQL */ `
  query HostWorkerView($appRef: String!, $limit: Int, $offset: Int) {
    hostWorkerView(appRef: $appRef, limit: $limit, offset: $offset) {
      total
      hasMore
      items {
        workerId
        workerUrn
        workerName
        placedHostsTotal
        placedHostsTruncated
        placedHosts { hostId label workdir family live refreshedAt lostAt }
        registeredOnlyTotal
        registeredOnlyTruncated
        registeredOnly { hostId label family live refreshedAt lostAt }
      }
    }
  }
`;

/** hrn:node:hadronmemory.com:specs:cor:api:120:04 — a client asks for no more than 20 unless its user chooses more. */
export const HOST_WORKER_PAGE_SIZE = 20;

export async function loadHostWorkers(client: GraphQLClient, appRef: string, offset: number): Promise<HostWorkersRead> {
  try {
    const r = await client.request<{ hostWorkerView: HostWorkerPage }>(HOST_WORKER_VIEW_QUERY, { appRef, limit: HOST_WORKER_PAGE_SIZE, offset });
    // The field is non-null in the schema; a null with no error is a broken answer, never an empty App.
    if (!r.hostWorkerView) return { kind: 'failed' };
    return { kind: 'ok', page: r.hostWorkerView };
  } catch (e) {
    const code = extractGqlErrorCode(e);
    if (code === 'FORBIDDEN' || code === 'NOT_FOUND' || code === 'APP_NOT_FOUND') return { kind: 'refused' };
    console.warn(`[host-workers] read for ${appRef} failed: ${code ?? 'no code'}`);
    return { kind: 'failed' };
  }
}
