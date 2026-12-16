import { describe, expect, it } from 'vitest';
import { VECTOR_HEALTH_LIMIT, embedFailedView, isVectorIndexRead, vectorIndexSummary, type MemoryVectorIndex, type ValidateMemoryResult, type VectorIndexRead } from './vector-health';

const finding = (kind: string, n: number, detail = `detail ${n}`) => ({
  kind, nodeId: `id-${n}`, nodeLoc: `loc:${n}`, nodeUrn: `hrn:node:acme.com:mem:loc:${n}`, detail,
});
const result = (over: Partial<ValidateMemoryResult> = {}): ValidateMemoryResult => ({
  ok: false, findings: [], totalFindings: 0, totalInformational: 0, truncated: false, nodesChecked: 10, skippedChecks: [], ...over,
});

describe('#1346 embedFailedView', () => {
  // #1465: a snapshot, not a live check. The maximum lives in hadron-server and this portal test cannot
  // observe it, so a server change will not fail here; the pin records the figure the portal assumes and
  // cites where it comes from (validateMemory clamps: Math.min(Math.max(limit ?? 200, 0), 1000),
  // hadron-server src/api/graphql/schema/resolvers.query.memory.ts:196). Asking for more is served as the
  // clamp, so it would only misstate the truncation counts.
  it('asks for 1000, the maximum validateMemory serves (snapshot of hadron-server resolvers.query.memory.ts:196)', () => {
    expect(VECTOR_HEALTH_LIMIT).toBe(1000);
  });

  it('keeps only EMBED_FAILED findings, one row each, with the detail as the reason', () => {
    const v = embedFailedView(result({
      findings: [finding('SPARSE', 1), finding('EMBED_FAILED', 2, 'dimension mismatch'), finding('BROKEN_REF', 3), finding('EMBED_FAILED', 4)],
      totalFindings: 4,
    }));
    expect(v.failed.map((f) => f.nodeId)).toEqual(['id-2', 'id-4']);
    expect(v.failed[0]).toMatchObject({ detail: 'dimension mismatch', nodeLoc: 'loc:2', nodeUrn: 'hrn:node:acme.com:mem:loc:2' });
    expect(v.truncation).toBeNull();
  });

  it('says so when the response is truncated, with the counts', () => {
    const v = embedFailedView(result({ findings: [finding('EMBED_FAILED', 1)], totalFindings: 1500, truncated: true }));
    expect(v.truncation).toEqual({ shown: 1, total: 1500 });
  });

  it('says so when totalFindings exceeds the findings returned even if truncated is false', () => {
    const v = embedFailedView(result({ findings: [finding('EMBED_FAILED', 1)], totalFindings: 3, truncated: false }));
    expect(v.truncation).toEqual({ shown: 1, total: 3 });
  });

  // #1533: server#2996 made totalFindings problems-only and added the
  // totalInformational count. A problems-free memory with many INDEX_TRUNCATED
  // declarations must not read "showing N of 0".
  it('counts informational declarations in the truncation total (#1533)', () => {
    const informational = Array.from({ length: 200 }, (_, i) => finding('INDEX_TRUNCATED', i + 1));
    const v = embedFailedView(result({
      findings: informational, totalFindings: 0, totalInformational: 450, truncated: true,
    }));
    expect(v.truncation).toEqual({ shown: 200, total: 450 });
    expect(v.failed).toEqual([]);
  });

  it('flags overflow by the problems+informational sum when problems alone fit the page and the server flag is false', () => {
    // Problems alone (1) fit the returned page (2), so only the SUM proves the
    // cap hid declarations — the problems-only comparison stays false (#1533).
    const v = embedFailedView(result({
      findings: [finding('EMBED_FAILED', 1), finding('INDEX_TRUNCATED', 2)],
      totalFindings: 1, totalInformational: 200, truncated: false,
    }));
    expect(v.truncation).toEqual({ shown: 2, total: 201 });
  });

  it('reports a skipped EMBED_FAILED check rather than an empty, healthy-looking list', () => {
    const v = embedFailedView(result({ skippedChecks: [{ check: 'EMBED_FAILED', reason: 'vector index off' }] }));
    expect(v.skipped).toBe('vector index off');
    expect(v.failed).toEqual([]);
  });

  it('ignores another skipped check', () => {
    expect(embedFailedView(result({ skippedChecks: [{ check: 'SCHEMA', reason: 'x' }] })).skipped).toBeNull();
  });

  it('keeps a null nodeUrn as absent', () => {
    const f = { ...finding('EMBED_FAILED', 1), nodeUrn: null };
    expect(embedFailedView(result({ findings: [f], totalFindings: 1 })).failed[0].nodeUrn).toBeNull();
  });
});

// ── portal#3360: Memory.vectorIndex (hadron-server#6771) ─────────────────────

describe('vectorIndexSummary (#3360)', () => {
  const counts = (over: Partial<MemoryVectorIndex> = {}): MemoryVectorIndex => ({ indexed: 5, waiting: 2, failed: 1, lastError: 'timeout', lastErrorAt: '2026-12-16T09:00:00Z', ...over });
  const ok = (value: MemoryVectorIndex | null): VectorIndexRead => ({ status: 'ok', value });

  it('shows nothing for null: the server answers null to anyone who may not manage the memory', () => {
    expect(vectorIndexSummary(ok(null), true)).toEqual({ kind: 'hidden' });
    expect(vectorIndexSummary(ok(null), false)).toEqual({ kind: 'hidden' });
  });

  it('carries the three counts, the code and its time through unchanged', () => {
    expect(vectorIndexSummary(ok(counts()), true)).toEqual({ kind: 'counts', ...counts() });
  });

  it('keeps a code the portal does not know exactly as the server sent it', () => {
    const s = vectorIndexSummary(ok(counts({ lastError: 'a-code-from-the-future' })), true);
    expect(s).toMatchObject({ kind: 'counts', lastError: 'a-code-from-the-future' });
  });

  it('reads zeros as "not indexed" when the memory is not indexed, not as three zeros', () => {
    const zeros = counts({ indexed: 0, waiting: 0, failed: 0, lastError: null, lastErrorAt: null });
    expect(vectorIndexSummary(ok(zeros), false)).toEqual({ kind: 'not-indexed' });
  });

  it('keeps the zeros of an indexed memory: an empty index is a fact, not "not indexed"', () => {
    const zeros = counts({ indexed: 0, waiting: 0, failed: 0, lastError: null, lastErrorAt: null });
    expect(vectorIndexSummary(ok(zeros), true)).toMatchObject({ kind: 'counts', indexed: 0, waiting: 0, failed: 0 });
  });

  it('never calls a memory with leftover counts "not indexed"', () => {
    expect(vectorIndexSummary(ok(counts()), false)).toMatchObject({ kind: 'counts' });
  });

  it('a failed read is its own state, never the hidden one', () => {
    expect(vectorIndexSummary({ status: 'unavailable' }, true)).toEqual({ kind: 'unavailable' });
  });
});

describe('portal#3372 isVectorIndexRead', () => {
  const ok = { indexed: 1, waiting: 2, failed: 3, lastError: null, lastErrorAt: null };
  it.each([
    [{ status: 'unavailable' }],
    [{ status: 'ok', value: null }],
    [{ status: 'ok', value: ok }],
    [{ status: 'ok', value: { ...ok, lastError: 'dimension-mismatch', lastErrorAt: '2026-12-16T12:00:00.000Z' } }],
  ])('accepts %j', (x) => expect(isVectorIndexRead(x)).toBe(true));
  it.each([
    [null], [undefined], ['ok'], [{}], [{ status: 'ok' }], [{ status: 'partial', value: ok }],
    [{ status: 'ok', value: { ...ok, failed: '3' } }],
    [{ status: 'ok', value: { indexed: 1, waiting: 2 } }],
    [{ status: 'ok', value: { ...ok, lastError: 7 } }],
  ])('refuses %j, so a malformed answer is never shown as counts', (x) => expect(isVectorIndexRead(x)).toBe(false));
});
