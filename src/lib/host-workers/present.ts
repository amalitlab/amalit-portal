import type { PlacedHost, RegisteredHost } from './types';

/**
 * portal#3323 — the state of one host, said from the server's facts and nothing derived.
 *
 * `live` false with `lostAt` null is a real state (the window passed and the sweep has not stamped it), so it is
 * never folded into "live" or into "never registered". A host under `registeredOnly` with `lostAt` set is "lost or
 * removed": removing a host stamps it too, and the portal cannot tell the two apart.
 */
export type HostState =
  | { kind: 'live' }
  | { kind: 'not-live' }
  | { kind: 'lost'; at: string }
  | { kind: 'lost-or-removed'; at: string }
  | { kind: 'never-registered' };

export function placedHostState(h: PlacedHost): HostState {
  if (h.live) return { kind: 'live' };
  if (h.lostAt) return { kind: 'lost', at: h.lostAt };
  if (h.refreshedAt === null) return { kind: 'never-registered' };
  return { kind: 'not-live' };
}

export function registeredHostState(h: RegisteredHost): HostState {
  if (h.live) return { kind: 'live' };
  if (h.lostAt) return { kind: 'lost-or-removed', at: h.lostAt };
  return { kind: 'not-live' };
}
