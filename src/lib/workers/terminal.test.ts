/**
 * portal#1492 (PT1) — a worker's terminal status in plain words. Every state and
 * reason the schema snapshot knows has a label; a value it does not know shows
 * fixed copy, never the raw code.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  terminalBadge,
  terminalHostViewOf,
  terminalCheckedAge,
  terminalLastTurn,
  terminalReasonLabel,
  terminalStateLabel,
  terminalSummary,
} from './terminal';

// portal#1495 (BLIND hygiene): resolved from this file, not the launcher's CWD.
const sdl = readFileSync(new URL('../../../schema/schema.graphql', import.meta.url), 'utf8');
function enumValues(name: string): string[] {
  const body = sdl.match(new RegExp(`enum ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
  return body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[a-z_]+$/.test(l));
}

const NOW = Date.parse('2026-10-31T12:00:00.000Z');

describe('labels', () => {
  it('reads the enums from the snapshot, so the test cannot go stale silently', () => {
    expect(enumValues('WorkerTerminalState').sort()).toEqual(['busy', 'dark', 'idle', 'locked']);
    expect(enumValues('WorkerTerminalReason').length).toBeGreaterThanOrEqual(11);
  });

  it.each(enumValues('WorkerTerminalState'))('state %s has a plain label, not its code', (s) => {
    const label = terminalStateLabel(s);
    expect(label).not.toBe('');
    expect(label).not.toBe('Unknown state');
    expect(label).not.toContain('_');
    expect(label.toLowerCase()).toBe(s);
  });

  it.each(enumValues('WorkerTerminalReason'))('reason %s has a plain label, not its code or the fallback', (r) => {
    const label = terminalReasonLabel(r);
    expect(label).not.toBe('Other reason');
    expect(label).not.toContain('_');
    expect(label).not.toBe(r);
  });

  it('keeps the agreed words for the common reasons', () => {
    expect(terminalReasonLabel('model_at_capacity')).toBe('Model at capacity');
    expect(terminalReasonLabel('menu_or_question')).toBe('Waiting at a menu or question');
    // portal#1938 (Holger): "Tickers" is the official name; supersedes the portal#1495 "wake-up is the reader-facing word" ruling. A single missed wake is not a missed ticker (hrn:node:hadronmemory.com:specs:cor:agt:080:15).
    expect(terminalReasonLabel('no_turn_for_due_ticker')).toBe('Missed its ticker wake');
  });

  it('an unknown state or reason shows fixed copy and logs nothing', () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    expect(terminalStateLabel('quantum')).toBe('Unknown state');
    expect(terminalReasonLabel('solar_flare')).toBe('Other reason');
    for (const s of spies) {
      expect(s).not.toHaveBeenCalled();
      s.mockRestore();
    }
  });
});

describe('terminalBadge', () => {
  const read = { status: 'locked', reason: 'model_at_capacity', checkedAt: '2026-10-31T11:55:00.000Z' };

  it('a visible reader with a returned null terminal sees Not reported', () => {
    expect(terminalBadge(null, true, NOW)).toMatchObject({ state: 'not-reported', label: 'Not reported' });
  });

  it('absent (no roster entry, failed or unselected read) is no badge, apart from a returned null', () => {
    expect(terminalBadge(undefined, true, NOW)).toBeNull();
    expect(terminalBadge(null, true, NOW)).not.toBeNull();
  });

  it('a reader without internals sees nothing, even for a terminal object or null', () => {
    expect(terminalBadge(read, false, NOW)).toBeNull();
    expect(terminalBadge(null, false, NOW)).toBeNull();
  });

  it.each([
    ['idle', null, 'Idle'],
    ['busy', null, 'Busy'],
    ['locked', 'model_at_capacity', 'Locked: Model at capacity'],
    ['dark', 'no_turn_for_due_ticker', 'Dark: Missed its ticker wake'],
  ])('%s with %s reads %s', (status, reason, summary) => {
    const b = terminalBadge({ status, reason, checkedAt: read.checkedAt }, true, NOW)!;
    expect(terminalSummary(b)).toBe(summary);
  });

  it('an unknown state or reason keeps the fixed copy in the summary', () => {
    const b = terminalBadge({ status: 'quantum', reason: 'solar_flare', checkedAt: read.checkedAt }, true, NOW)!;
    expect(b.state).toBe('unknown');
    expect(terminalSummary(b)).toBe('Unknown state: Other reason');
    expect(terminalSummary(b)).not.toContain('solar');
    expect(terminalSummary(b)).not.toContain('quantum');
  });

  it('#1948 an old report withholds its status and reason without mutating the stored report', () => {
    const b = terminalBadge({ status: 'busy', reason: null, checkedAt: '2026-10-01T00:00:00.000Z' }, true, NOW)!;
    expect(b.state).toBe('stale');
    expect(terminalSummary(b)).toBe('Stale');
  });
});

describe('age', () => {
  it('says how long ago it was checked, and nothing else', () => {
    expect(terminalCheckedAge('2026-10-31T11:55:00.000Z', NOW)).toMatch(/^checked .*ago$/);
    expect(terminalCheckedAge('2026-10-01T00:00:00.000Z', NOW)).toMatch(/^checked .*ago$/);
  });
  it('a future, missing or unparsable checkedAt is time unknown', () => {
    expect(terminalCheckedAge('2026-10-31T13:00:00.000Z', NOW)).toBe('checked: time unknown');
    expect(terminalCheckedAge('not a date', NOW)).toBe('checked: time unknown');
    expect(terminalCheckedAge(null, NOW)).toBe('checked: time unknown');
  });
  it('a null, future or unparsable lastTurnAt is not known', () => {
    expect(terminalLastTurn(null, NOW)).toBe('Last turn: not known');
    expect(terminalLastTurn('2026-10-31T13:00:00.000Z', NOW)).toBe('Last turn: not known');
    expect(terminalLastTurn('nope', NOW)).toBe('Last turn: not known');
    expect(terminalLastTurn('2026-10-31T11:00:00.000Z', NOW)).toMatch(/^Last turn: .*ago$/);
  });

  // portal#1495 P2 — a report a moment ahead of the page clock is skew, not a
  // lie: the server accepts a checkedAt up to 120 s ahead when written, so a
  // viewer whose clock trails by a second would otherwise read "time unknown"
  // on the freshest report there is. Display grace: exactly 60 s, inclusive,
  // clamped to the zero-age word. Never "in N sec.". Beyond it: unknown, and
  // nothing about the stored report changes (issue gate 6568261816, Vera FIT
  // 6568235885 — a client display policy, not server invalidity).
  describe('a future instant within a 60-second grace reads as now (portal#1495)', () => {
    const ahead = (ms: number) => new Date(NOW + ms).toISOString();
    it('a checkedAt 1 s ahead reads "checked now", never future wording', () => {
      expect(terminalCheckedAge(ahead(1_000), NOW)).toBe('checked now');
    });
    it('the grace is inclusive at exactly 60 s', () => {
      expect(terminalCheckedAge(ahead(60_000), NOW)).toBe('checked now');
    });
    it('one millisecond past the grace is time unknown again', () => {
      expect(terminalCheckedAge(ahead(60_001), NOW)).toBe('checked: time unknown');
    });
    it('a lastTurnAt gets the same inclusive grace: "Last turn: now" inside, "not known" beyond', () => {
      expect(terminalLastTurn(ahead(1_000), NOW)).toBe('Last turn: now');
      expect(terminalLastTurn(ahead(60_000), NOW)).toBe('Last turn: now');
      expect(terminalLastTurn(ahead(60_001), NOW)).toBe('Last turn: not known');
    });
  });
});


describe('#1948 read-time staleness', () => {
  const at = (age: number) => new Date(NOW - age).toISOString();
  it.each(['idle', 'busy', 'locked', 'dark', 'quantum'])('withholds old %s and its reason, keeping the age', (status) => {
    const report = { status, reason: 'model_at_capacity', checkedAt: at(8 * 60 * 60_000) };
    const b = terminalBadge(report, true, NOW)!;
    expect(b).toMatchObject({state: 'stale', label: 'Stale', reason: null, checkedAt: report.checkedAt});
    expect(terminalSummary(b)).toBe('Stale');
    expect(terminalCheckedAge(b.checkedAt, NOW)).toMatch(/8.*ago/);
    expect(report).toEqual({status, reason: 'model_at_capacity', checkedAt: at(8 * 60 * 60_000)});
  });
  it.each([3 * 60_000, 30 * 60_000])('age %i ms is still fresh (strict older-than boundary)', (age) => {
    expect(terminalBadge({status: 'idle', checkedAt: at(age)}, true, NOW)).toMatchObject({state: 'idle', label: 'Idle'});
  });
  it('one millisecond past thirty minutes is stale', () => {
    expect(terminalBadge({status: 'idle', checkedAt: at(30 * 60_000 + 1)}, true, NOW)?.state).toBe('stale');
  });
  it.each([undefined, null, '', 'invalid', at(-59_000), at(-60_000), at(-60_001)])('unknown/future checkedAt %s is not claimed stale', (checkedAt) => {
    expect(terminalBadge({status: 'idle', checkedAt}, true, NOW)?.state).toBe('idle');
  });
  it('old but hidden data stays absent, including unknown status/reason', () => {
    expect(terminalBadge({status:'quantum',reason:'solar_flare',checkedAt:at(8*60*60_000)}, false, NOW)).toBeNull();
  });
});

// portal#3290 (hadron-server#6399): after a worker moves host, the stored report of the old host
// must not decide its status, and a host that runs no sweep is "No sweep", not "Stale". Display
// rules only: the stored report is never changed (hrn:node:hadronmemory.com:specs:cor:agt:070:08).
describe('#3290 host-aware terminal status', () => {
  const at = (msAgo: number) => new Date(NOW - msAgo).toISOString();
  const report = (host: string, msAgo: number, status = 'busy') => ({ status, checkedAt: at(msAgo), host: { id: host } });
  const view = (over: Partial<NonNullable<Parameters<typeof terminalBadge>[3]>> = {}) => ({
    assignedHostIds: ['m1-qa'] as string[] | null,
    sweep: { 'm1-qa': 'ran', orca1: 'ran' } as Record<string, 'ran' | 'none' | 'unknown'>,
    sweepMode: 'APPLY' as string | null | undefined,
    ...over,
  });
  const MIN = 60_000;

  it('ignores a report from a host the worker is no longer assigned to: it reads as Not reported', () => {
    const b = terminalBadge(report('orca1', 5 * MIN), true, NOW, view());
    expect(b?.state).toBe('not-reported');
    expect(b?.label).toBe('Not reported');
    expect(b?.reason).toBeNull();
  });

  it('ignores a stale report from an unassigned host too, not as Stale', () => {
    expect(terminalBadge(report('orca1', 40 * MIN), true, NOW, view())?.state).toBe('not-reported');
  });

  it('a worker assigned to no host has no report that counts', () => {
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, view({ assignedHostIds: [] }))?.state).toBe('not-reported');
  });

  it('keeps a report from an assigned host', () => {
    expect(terminalBadge(report('m1-qa', 5 * MIN, 'idle'), true, NOW, view())?.state).toBe('idle');
  });

  it('an unknown assignment (null) keeps today’s label rather than guess', () => {
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, view({ assignedHostIds: null }))?.state).toBe('busy');
  });

  it('an old report from a host with no recorded sweep reads No sweep, not Stale', () => {
    const b = terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweep: { 'm1-qa': 'none' } }));
    expect(b?.state).toBe('no-sweep');
    expect(b?.label).toBe('No sweep');
    expect(b?.reason).toBeNull();
  });

  it('a host that reported and stopped still reads Stale', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view())?.label).toBe('Stale');
  });

  it('sweepMode OFF reads No sweep even where a run was once recorded', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: 'OFF' }))?.label).toBe('No sweep');
  });

  it('a null or missing sweepMode is unknown, never OFF', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: null }))?.label).toBe('Stale');
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: undefined }))?.label).toBe('Stale');
  });

  it('an unreadable sweep record keeps Stale rather than guess', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweep: { 'm1-qa': 'unknown' } }))?.label).toBe('Stale');
  });

  it('No sweep never hides a fresh report', () => {
    const b = terminalBadge(report('m1-qa', 5 * MIN), true, NOW, view({ sweep: { 'm1-qa': 'none' }, sweepMode: 'OFF' }));
    expect(b?.state).toBe('busy');
    expect(b?.label).toBe('Busy');
  });

  it('without a host view, or a report naming no host, nothing changes', () => {
    expect(terminalBadge(report('orca1', 40 * MIN), true, NOW)?.label).toBe('Stale');
    expect(terminalBadge({ status: 'busy', checkedAt: at(5 * MIN) }, true, NOW, view())?.state).toBe('busy');
  });

  it('does not change the stored report', () => {
    const r = report('orca1', 5 * MIN);
    const before = JSON.stringify(r);
    terminalBadge(r, true, NOW, view());
    expect(JSON.stringify(r)).toBe(before);
  });

  // Fix head: the LOCAL and BLIND seats found the two decisions were independent, so a partly failed read could still change the label.
  it('unknown assignments with a known "none" sweep keep today’s label (Stale), not No sweep', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ assignedHostIds: null, sweep: { 'm1-qa': 'none' } }))?.label).toBe('Stale');
  });

  it('known unassignment with an unreadable sweep keeps today’s label, not Not reported', () => {
    expect(terminalBadge(report('orca1', 40 * MIN), true, NOW, view({ sweep: { orca1: 'unknown' } }))?.label).toBe('Stale');
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, view({ sweep: { orca1: 'unknown' } }))?.state).toBe('busy');
  });

  it('a host missing from the sweep map is unknown', () => {
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, view({ sweep: {} }))?.state).toBe('busy');
  });

  it('a report from either of two assigned hosts counts', () => {
    const v = view({ assignedHostIds: ['m1-qa', 'orca1'] });
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, v)?.state).toBe('busy');
    expect(terminalBadge(report('m1-qa', 5 * MIN), true, NOW, v)?.state).toBe('busy');
  });

  it('a worker id that collides with Object.prototype is an unassigned worker, not a crash', () => {
    const hosts = { assigned: { w1: ['m1-qa'] }, sweep: { orca1: 'ran' as const } };
    for (const id of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      expect(terminalHostViewOf(hosts, id, 'APPLY')?.assignedHostIds).toEqual([]);
    }
  });

  // Peter's ruling on the partial-read finding: OFF decides only after this host's sweep read answered.
  it('OFF with this host’s runs read failed keeps an assigned host’s old report Stale', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: 'OFF', sweep: { 'm1-qa': 'unknown' } }))?.label).toBe('Stale');
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: 'OFF', sweep: {} }))?.label).toBe('Stale');
  });

  it('OFF with the runs read failed leaves a report from a host the worker left as it was', () => {
    expect(terminalBadge(report('orca1', 5 * MIN), true, NOW, view({ sweepMode: 'OFF', sweep: { orca1: 'unknown' } }))?.state).toBe('busy');
    expect(terminalBadge(report('orca1', 40 * MIN), true, NOW, view({ sweepMode: 'OFF', sweep: {} }))?.label).toBe('Stale');
  });

  it('a withheld (null) sweepMode with an empty run list still reads No sweep', () => {
    expect(terminalBadge(report('m1-qa', 40 * MIN), true, NOW, view({ sweepMode: null, sweep: { 'm1-qa': 'none' } }))?.label).toBe('No sweep');
  });
});
