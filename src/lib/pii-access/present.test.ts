import { describe, expect, it } from 'vitest';
import { fmtRunTime } from '$lib/flow/runs';
import { actorLabel, kindLabel, summary } from './present';
import type { PiiRecord } from './types';

const actor = { id: 'u1', kind: 'PERSON' as const, name: 'Ada', erased: false };
const row = (over: Partial<PiiRecord>): PiiRecord => ({
  id: 'r', kind: 'ACCESS', recordedAt: '2026-12-01T10:00:00Z', actor, harness: null, toolName: null, path: null, listRevision: null,
  missedCount: null, gapFirstAt: null, gapLastAt: null, entries: null, reviewerUserIds: null, sessionId: null, ...over,
});

describe('the four row kinds', () => {
  it('names each kind', () => {
    expect(['ACCESS', 'GAP', 'LIST_CHANGE', 'REVIEWERS_CHANGE'].map((k) => kindLabel(k as never))).toEqual(['Access', 'Gap', 'List changed', 'Reviewers changed']);
  });
  it('ACCESS says the tool, the path and the harness, and says "no path" for a tool that names none', () => {
    expect(summary(row({ toolName: 'Read', path: 'a/b.csv', harness: 'claude' }))).toBe('Read on a/b.csv (claude)');
    expect(summary(row({ toolName: 'Grep' }))).toBe('Grep on no path');
  });
  it('GAP says how many accesses were missed, and between which times', () => {
    const s = summary(row({ kind: 'GAP', missedCount: 7, gapFirstAt: '2026-12-01T10:00:00Z', gapLastAt: '2026-12-01T11:00:00Z' }));
    expect(s).toMatch(/^7 accesses were missed between .+ and .+\.$/);
    expect(s).toContain(fmtRunTime('2026-12-01T10:00:00Z'));
    expect(summary(row({ kind: 'GAP', missedCount: 1, gapFirstAt: '2026-12-01T10:00:00Z', gapLastAt: '2026-12-01T10:00:00Z' }))).toMatch(/^1 access was missed/);
  });
  it('LIST_CHANGE counts the new list; REVIEWERS_CHANGE names who, by name when known and by id when not', () => {
    expect(summary(row({ kind: 'LIST_CHANGE', entries: [{ kind: 'PATH', pattern: 'x' }, { kind: 'TOOL', pattern: 'y' }] }))).toBe('List replaced, 2 entries');
    expect(summary(row({ kind: 'LIST_CHANGE', entries: [{ kind: 'PATH', pattern: 'x' }] }))).toBe('List replaced, 1 entry');
    expect(summary(row({ kind: 'REVIEWERS_CHANGE', reviewerUserIds: ['u1', 'u9'] }), { u1: 'Ada' })).toBe('Reviewers replaced: Ada, u9');
    expect(summary(row({ kind: 'REVIEWERS_CHANGE', reviewerUserIds: [] }))).toBe('Reviewers replaced: nobody is named.');
  });
  it('an actor whose account is gone shows no name, never a blank', () => {
    expect(actorLabel({ ...actor, name: null, erased: true })).toBe('Person: Removed account (u1)');
    expect(actorLabel({ id: 'w1', kind: 'WORKER', name: 'Gemma', erased: false })).toBe('Worker: Gemma (w1)');
  });
  it('#3408: a null name on an account that still exists is not called removed; the id is shown', () => {
    const label = actorLabel({ ...actor, name: null, erased: false });
    expect(label).not.toContain('Removed account');
    expect(label).toBe('Person: No name shown (u1)');
    expect(actorLabel({ id: 'w1', kind: 'WORKER', name: null, erased: false })).toBe('Worker: No name shown (w1)');
  });
  it('#3408: an erased actor is removed even when the server still sends a name', () => {
    expect(actorLabel({ ...actor, name: 'Ada', erased: true })).toBe('Person: Removed account (u1)');
  });
  it('#3408: a reviewer whose name is null is named by id in the replaced line', () => {
    expect(summary(row({ kind: 'REVIEWERS_CHANGE', reviewerUserIds: ['u1', 'u9'] }), { u1: null, u9: 'Bo' })).toBe('Reviewers replaced: u1, Bo');
  });
  it('a kind a newer server adds is named, never a blank', () => {
    expect(kindLabel('REDACTION' as never)).toBe('REDACTION');
    expect(summary(row({ kind: 'REDACTION' as never }))).toContain('REDACTION');
  });
});
