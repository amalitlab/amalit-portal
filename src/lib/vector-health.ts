/**
 * portal#1346 — the "Vector index health" panel's read of `validateMemory`.
 *
 * The server has no check filter: `validateMemory(memoryRef, limit)` runs every
 * check and caps the COMBINED findings. So the panel asks for the most it may
 * (VECTOR_HEALTH_LIMIT), keeps EMBED_FAILED client-side, and says so when the
 * cap may have hidden some. Pure: no fetching, no DOM.
 */

/**
 * The server's maximum `limit`; its default is 200. `validateMemory` never refuses a limit, it
 * clamps it: `Math.min(Math.max(limit ?? 200, 0), 1000)` (hadron-server
 * src/api/graphql/schema/resolvers.query.memory.ts:196), so a larger value is served as 1000.
 */
export const VECTOR_HEALTH_LIMIT = 1000;

export interface ValidateMemoryResult {
  /** True only when every check ran and none found a problem (hrn:node:hadronmemory.com:specs:cor:api:280:01). */
  ok: boolean;
  findings: Array<{ kind: string; nodeId: string; nodeLoc: string; nodeUrn: string | null; detail: string }>;
  /** Problems only — informational declarations are counted separately (server#2996, portal#1533). */
  totalFindings: number;
  /** Informational declarations (INDEX_TRUNCATED); never in `totalFindings`. */
  totalInformational: number;
  truncated: boolean;
  nodesChecked: number;
  skippedChecks: Array<{ check: string; reason: string }>;
}

export interface VectorHealthRow {
  nodeId: string;
  nodeLoc: string;
  /** Null when the server could not compose one; rendered as absent. */
  nodeUrn: string | null;
  /** The finding's `detail`: the reason, shown escaped. */
  detail: string;
}

export interface VectorHealthView {
  failed: VectorHealthRow[];
  /** Set when other check kinds may have crowded EMBED_FAILED rows out of `findings`. */
  truncation: { shown: number; total: number } | null;
  /** The skip reason when the EMBED_FAILED check did not run: an empty list then proves nothing. */
  skipped: string | null;
}

export function embedFailedView(res: ValidateMemoryResult): VectorHealthView {
  const failed = res.findings
    .filter((f) => f.kind === 'EMBED_FAILED')
    .map((f) => ({ nodeId: f.nodeId, nodeLoc: f.nodeLoc, nodeUrn: f.nodeUrn ?? null, detail: f.detail }));
  // The page holds problems and informational declarations; the true total is
  // both counts (the server's `truncated` uses the same sum). Counting only
  // `totalFindings` read as "showing N of 0" once it became problems-only
  // (server#2996, portal#1533).
  const total = res.totalFindings + res.totalInformational;
  const capped = res.truncated || total > res.findings.length;
  return {
    failed,
    truncation: capped ? { shown: res.findings.length, total } : null,
    skipped: res.skippedChecks.find((c) => c.check === 'EMBED_FAILED')?.reason ?? null,
  };
}

/**
 * portal#3360 — `Memory.vectorIndex` (hadron-server#6771, hrn:node:hadronmemory.com:specs:cor:rag:010:01, hrn:node:hadronmemory.com:specs:cor:api:280:01): counts that
 * are disjoint and need not add up to the node count, so the portal shows no percentage. `failed`
 * includes nodes the server retries by itself. `lastError` is a code from a closed server list; the
 * portal shows whatever it is given, so a code added later still reads.
 */
export interface MemoryVectorIndex {
  indexed: number;
  waiting: number;
  failed: number;
  lastError: string | null;
  lastErrorAt: string | null;
}

/**
 * The loader's read of the field. `ok` with a null value is the server's answer to someone who may not
 * manage the memory; `unavailable` is a read that failed. They are different facts and never share a state.
 */
export type VectorIndexRead = { status: 'ok'; value: MemoryVectorIndex | null } | { status: 'unavailable' };

/** portal#3372: what the counts endpoint answered, checked before it replaces what the page shows. */
export function isVectorIndexRead(x: unknown): x is VectorIndexRead {
  if (typeof x !== 'object' || x === null) return false;
  const r = x as { status?: unknown; value?: unknown };
  if (r.status === 'unavailable') return true;
  if (r.status !== 'ok') return false;
  if (r.value === null) return true;
  if (typeof r.value !== 'object') return false;
  const v = r.value as Record<string, unknown>;
  return ['indexed', 'waiting', 'failed'].every((k) => typeof v[k] === 'number')
    && (v.lastError === null || typeof v.lastError === 'string')
    && (v.lastErrorAt === null || typeof v.lastErrorAt === 'string');
}

export type VectorIndexSummary =
  | { kind: 'hidden' }
  | { kind: 'unavailable' }
  | { kind: 'not-indexed' }
  | ({ kind: 'counts' } & MemoryVectorIndex);

/**
 * @param memoryIsIndexed whether the memory is indexed at all: its saved setting is on, or it is a `system`
 *   memory, which is always indexed whatever the setting says (hrn:node:hadronmemory.com:specs:cor:rag:010:01). A memory that is not
 *   indexed reads all zeros, and zeros there are not "healthy", so they read as "not indexed".
 */
export function vectorIndexSummary(read: VectorIndexRead, memoryIsIndexed: boolean): VectorIndexSummary {
  if (read.status === 'unavailable') return { kind: 'unavailable' };
  const v = read.value;
  if (v === null) return { kind: 'hidden' };
  const allZero = v.indexed === 0 && v.waiting === 0 && v.failed === 0 && v.lastError === null;
  if (!memoryIsIndexed && allZero) return { kind: 'not-indexed' };
  return { kind: 'counts', indexed: v.indexed, waiting: v.waiting, failed: v.failed, lastError: v.lastError, lastErrorAt: v.lastErrorAt };
}
