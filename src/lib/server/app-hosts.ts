import type { GraphQLClient } from 'graphql-request';
import { extractGqlErrorCode } from '$lib/gql-error';
import { APP_HOST_REGISTRATIONS_QUERY, APP_TERMINAL_HOST_LISTS_QUERY, APP_TERMINAL_HOST_SETUP_QUERY, HOST_SWEEP_RUN_EXISTS_QUERY } from '$lib/server/queries';

/** One row of the host picker. */
export type AppHost = { hostId: string; label: string; live: boolean };

/**
 * portal#2311 — the App's registered hosts, classified. A refusal is `refused`
 * and an outage is `failed`; neither is ever an empty list, so "no hosts are
 * registered" is only said about a reader the server answered for
 * (hrn:node:hadronmemory.com:specs:cor:agt:050:21 gates the read). Never throws
 * and carries no server text.
 */
export type AppHostsRead = { kind: 'ok'; hosts: AppHost[] } | { kind: 'refused' } | { kind: 'failed' };

export async function loadAppHosts(client: GraphQLClient, appRef: string): Promise<AppHostsRead> {
  try {
    const r = await client.request<{ hostRegistrations: AppHost[] }>(APP_HOST_REGISTRATIONS_QUERY, { appRef });
    const hosts = r.hostRegistrations
      .map((x) => ({ hostId: x.hostId, label: x.label, live: x.live }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.hostId.localeCompare(b.hostId));
    return { kind: 'ok', hosts };
  } catch (e) {
    // Denied and missing are indistinguishable to a reader outside the App: both are a refusal, not an outage to retry.
    const code = extractGqlErrorCode(e);
    if (code === 'FORBIDDEN' || code === 'NOT_FOUND' || code === 'APP_NOT_FOUND') return { kind: 'refused' };
    console.warn(`[app-hosts] host read for ${appRef} failed:`, e);
    return { kind: 'failed' };
  }
}

/**
 * portal#3290 (hadron-server#6399) — what the roster needs to tell a report from a host the worker
 * left from a live one: per worker, the hosts it is assigned to (by the App's hostSetupSource), and per
 * reporting host, whether the server recorded a sweep run. Ids only, read through the gates the App's
 * readers already pass; never throws and carries no server text.
 *
 * Anything that fails or is refused is `unknown`, which the badge reads as "keep today's label": a
 * guess here would hide a live worker or call a dead host healthy. `hostSweepRunsPage` answers
 * HOST_NOT_FOUND for a host with neither a registration nor a run, which is "no run recorded", not a
 * failure of the view.
 */
export type TerminalHostContext = {
  /** worker id -> assigned host ids; null when the assignment could not be read. */
  assigned: Record<string, string[]> | null;
  sweep: Record<string, 'ran' | 'none' | 'unknown'>;
};

/** The host context is optional enrichment: past this, the badge keeps today's label rather than hold the page. */
export const HOST_CONTEXT_TIMEOUT_MS = 4000;

export const UNKNOWN_TERMINAL_HOSTS: TerminalHostContext = { assigned: null, sweep: {} };

type SetupRead = { hostSetup: { source: 'HOST' | 'SERVER'; assignments: { hostId: string; workerId: string }[] } };
type ListsRead = { hostRegistrations: { hostId: string; workers: { workerId: string }[] }[] };

export async function loadTerminalHostContext(client: GraphQLClient, appRef: string, reportHostIds: Iterable<string>): Promise<TerminalHostContext> {
  const hostIds = [...new Set(reportHostIds)];
  const [assigned, sweepEntries] = await Promise.all([
    (async (): Promise<Record<string, string[]> | null> => {
      try {
        const { hostSetup } = await client.request<SetupRead>(APP_TERMINAL_HOST_SETUP_QUERY, { appRef });
        // No prototype: a worker id like "constructor" is data, never an inherited member.
        const out: Record<string, string[]> = Object.create(null);
        const add = (workerId: string, hostId: string) => (out[workerId] ??= []).push(hostId);
        if (hostSetup.source === 'SERVER') {
          for (const a of hostSetup.assignments) add(a.workerId, a.hostId);
        } else if (hostSetup.source === 'HOST') {
          const { hostRegistrations } = await client.request<ListsRead>(APP_TERMINAL_HOST_LISTS_QUERY, { appRef });
          for (const h of hostRegistrations) for (const w of h.workers) add(w.workerId, h.hostId);
        } else {
          return null; // a source this build has never seen: do not guess whose assignments count
        }
        return out;
      } catch (e) {
        console.warn(`[app-hosts] host assignments for ${appRef} unreadable (${extractGqlErrorCode(e) ?? 'transport'})`);
        return null;
      }
    })(),
    Promise.all(
      hostIds.map(async (hostId): Promise<[string, 'ran' | 'none' | 'unknown']> => {
        try {
          const r = await client.request<{ hostSweepRunsPage: { total: number } }>(HOST_SWEEP_RUN_EXISTS_QUERY, { appRef, hostId });
          // portal#3735: a count (`limit: 0`), not a row. Anything but a count is a malformed answer: unknown, never "none".
          const total = r.hostSweepRunsPage?.total;
          if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) return [hostId, 'unknown'];
          return [hostId, total > 0 ? 'ran' : 'none'];
        } catch (e) {
          const code = extractGqlErrorCode(e);
          if (code === 'HOST_NOT_FOUND') return [hostId, 'none'];
          console.warn(`[app-hosts] sweep runs for ${appRef} host unreadable (${code ?? 'transport'})`);
          return [hostId, 'unknown'];
        }
      }),
    ),
  ]);
  return { assigned, sweep: Object.fromEntries(sweepEntries) };
}
