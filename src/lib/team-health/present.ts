/**
 * portal#2322 — display formatting of the server's teamHealth answer. The
 * server decides darkness (the gate's binding reading 1); these helpers only
 * shape the numbers it already answered: a duration ("how long it has
 * lasted") and the wake counts and ages (counts and ages only, never message
 * text — hrn:node:hadronmemory.com:specs:cor:agt:050:34).
 *
 * The TYPES and the validator live here — a client-safe module — because the
 * banner (client) and the server read share one contract home; a component
 * must not reach into `$lib/server/*`, even for a type.
 */

/** The server's teamHealth answer for one App (hadron-server#4531). */
export type TeamHealth = {
  appId?: string;
  dark: boolean;
  episodeStart: string | null;
  windowSeconds?: number;
  /** hadron-server#7170: when the workers' ages were worked out (the evaluator's last pass, or the read itself when `live`). */
  asOf?: string;
  /** hadron-server#7170: true when no recent evaluator pass existed and the server worked the answer out for this read. A normal answer, not an error. */
  live?: boolean;
  workers: ReadonlyArray<{ workerId: string; role: string | null; oldestWakeAgeSeconds: number | null }>;
};

/** What the banner's endpoint answers: the read, a refusal, or a degrade. */
export type TeamHealthRead =
  | { kind: 'ok'; value: TeamHealth }
  | { kind: 'hidden' }
  | { kind: 'failed' };

/**
 * Refuse a malformed payload before it reaches a `$derived` on the shared App
 * layout: `wakeStats` throws on a missing
 * `workers`, and a throw inside a layout's derived breaks every App page. An
 * `ok` whose value fails this never becomes `read`; it degrades to `failed`
 * like any other unreadable answer. It checks only what the banner derives
 * (`dark`, `episodeStart`, `workers`, and `asOf` / `live` when present): a server change dropping an unused
 * field must not amber every read.
 */
export function isTeamHealth(v: unknown): v is TeamHealth {
  if (typeof v !== 'object' || v === null) return false;
  const t = v as Record<string, unknown>;
  if (typeof t.dark !== 'boolean') return false;
  if (t.episodeStart !== null && typeof t.episodeStart !== 'string') return false;
  if (t.asOf !== undefined && t.asOf !== null && typeof t.asOf !== 'string') return false;
  if (t.live !== undefined && t.live !== null && typeof t.live !== 'boolean') return false;
  if (!Array.isArray(t.workers)) return false;
  return t.workers.every((w) => {
    if (typeof w !== 'object' || w === null) return false;
    const r = w as Record<string, unknown>;
    return (
      typeof r.workerId === 'string' &&
      (r.role === null || typeof r.role === 'string') &&
      (r.oldestWakeAgeSeconds === null || typeof r.oldestWakeAgeSeconds === 'number')
    );
  });
}

/** A span in seconds as "2h 13m" / "3d 2h" / "45s"; a negative span clamps to zero (clock skew). */
export function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(s / 86_400);
  const hours = Math.floor((s % 86_400) / 3_600);
  const minutes = Math.floor((s % 3_600) / 60);
  const seconds = s % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0) return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

/** How many workers have a due unacknowledged wake, and the oldest one's age. Pure display formatting. */
export function wakeStats(workers: ReadonlyArray<{ oldestWakeAgeSeconds: number | null }>): { count: number; oldestSeconds: number | null } {
  let count = 0;
  let oldest: number | null = null;
  for (const w of workers) {
    if (w.oldestWakeAgeSeconds == null) continue;
    count += 1;
    if (oldest == null || w.oldestWakeAgeSeconds > oldest) oldest = w.oldestWakeAgeSeconds;
  }
  return { count, oldestSeconds: oldest };
}

/** The as-of time as local "07:12:40"; empty when it is missing or unparsable, so no "Invalid Date" ever shows. */
export function fmtAsOf(asOf: string | null | undefined): string {
  if (!asOf) return '';
  const d = new Date(asOf);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

/**
 * What "the answer has not changed" means for back-off: darkness, the episode
 * and which workers hold a due wake. `asOf`, `live` and the ages are left out
 * on purpose: the server advances every age to the time of the read, so they
 * differ on every poll even when nothing happened.
 */
export function healthFingerprint(h: TeamHealth): string {
  return JSON.stringify([h.dark, h.episodeStart, [...h.workers].sort((a, b) => (a.workerId < b.workerId ? -1 : a.workerId > b.workerId ? 1 : 0)).map((w) => [w.workerId, w.oldestWakeAgeSeconds != null])]);
}

/** The wait before the next read: the base, doubled once an answer repeats, never more than twice the base (a monitoring surface must not go quiet for minutes). */
export function nextRefreshDelay(baseMs: number, unchanged: number): number {
  return baseMs * 2 ** Math.min(Math.max(0, unchanged), 1);
}
