/**
 * portal#3303 (hadron-server#4531, hrn:node:hadronmemory.com:specs:cor:agt:050:34): the read of the App's dark-team
 * window, as three states a page must keep apart. The server's read-back for the setting is
 * `teamHealth.windowSeconds`, so this reads that through the banner's classifier.
 *
 *   ok      the stored window in seconds
 *   hidden  the server refused the read as it would for a non-participant: the setting is absent
 *   failed  anything else: the read did not answer. Said so, never shown as the default.
 */
import type { GraphQLClient } from 'graphql-request';
import { loadAppTeamHealth } from '$lib/server/app-team-health';

export type TeamDarkWindowRead = { kind: 'ok'; seconds: number } | { kind: 'hidden' } | { kind: 'failed' };

export async function loadTeamDarkWindow(client: GraphQLClient, appRef: string): Promise<TeamDarkWindowRead> {
  const r = await loadAppTeamHealth(client, appRef);
  if (r.kind !== 'ok') return { kind: r.kind };
  // A server that does not say is not a server that said 1800: failed, never the default.
  const seconds = r.value?.windowSeconds;
  return typeof seconds === 'number' ? { kind: 'ok', seconds } : { kind: 'failed' };
}
