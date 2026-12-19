import { describe, expect, it } from 'vitest';
import { fmtAsOf, fmtDuration, healthFingerprint, isTeamHealth, nextRefreshDelay, wakeStats } from './present';

describe('fmtDuration (portal#2322: how long the episode has lasted, display formatting only)', () => {
  it('renders seconds under a minute', () => {
    expect(fmtDuration(0)).toBe('0s');
    expect(fmtDuration(45)).toBe('45s');
  });

  it('renders minutes with seconds, hours with minutes, days with hours', () => {
    expect(fmtDuration(125)).toBe('2m 5s');
    expect(fmtDuration(3600)).toBe('1h');
    expect(fmtDuration(8010)).toBe('2h 13m');
    expect(fmtDuration(3 * 86_400 + 7_200)).toBe('3d 2h');
  });

  it('never renders a negative span (a clock skew backwards clamps to zero)', () => {
    expect(fmtDuration(-5)).toBe('0s');
  });
});

describe('wakeStats (counts and ages only, from the server\'s answer)', () => {
  it('counts the workers with a due unacknowledged wake and keeps the oldest age', () => {
    expect(wakeStats([{ oldestWakeAgeSeconds: 30 }, { oldestWakeAgeSeconds: null }, { oldestWakeAgeSeconds: 900 }])).toEqual({
      count: 2,
      oldestSeconds: 900,
    });
  });

  it('answers none when every worker is quiet', () => {
    expect(wakeStats([{ oldestWakeAgeSeconds: null }, { oldestWakeAgeSeconds: null }])).toEqual({ count: 0, oldestSeconds: null });
    expect(wakeStats([])).toEqual({ count: 0, oldestSeconds: null });
  });
});

describe('isTeamHealth (refuse a malformed payload before it reaches the layout)', () => {
  const ok = (over: Record<string, unknown> = {}) => ({
    appId: 'app-1',
    dark: false,
    episodeStart: null,
    windowSeconds: 1800,
    workers: [{ workerId: 'w1', role: null, oldestWakeAgeSeconds: null }],
    ...over,
  });

  it('accepts the contract shape, including null roles, ages and start', () => {
    expect(isTeamHealth(ok())).toBe(true);
    expect(isTeamHealth(ok({ dark: true, episodeStart: '2026-11-29T07:00:00Z', workers: [{ workerId: 'w1', role: 'coordinator', oldestWakeAgeSeconds: 900 }] }))).toBe(true);
  });

  it('validates only what the banner derives: dark, episodeStart, workers — a dropped appId or windowSeconds never ambers a read', () => {
    const { appId: _a, windowSeconds: _w, ...lean } = ok();
    expect(isTeamHealth(lean)).toBe(true);
    expect(isTeamHealth(ok({ appId: 7, windowSeconds: '1800' }))).toBe(true);
  });

  it('refuses what wakeStats would throw on, or the template would misrender', () => {
    for (const v of [
      null,
      'dark',
      {},
      ok({ dark: 'yes' }),
      ok({ episodeStart: 5 }),
      ok({ workers: undefined }),
      ok({ workers: [{}] }),
      ok({ workers: [{ workerId: 7, role: null, oldestWakeAgeSeconds: null }] }),
    ]) {
      expect(isTeamHealth(v)).toBe(false);
    }
  });
});

describe('fmtAsOf (portal#3456: the time the ages were worked out)', () => {
  it('shows the local wall-clock time with seconds', () => {
    const iso = new Date(2026, 11, 18, 7, 12, 40).toISOString();
    expect(fmtAsOf(iso)).toBe('07:12:40');
  });
  it('answers an empty string for a missing or unparsable time, never "Invalid Date"', () => {
    expect(fmtAsOf(undefined)).toBe('');
    expect(fmtAsOf(null)).toBe('');
    expect(fmtAsOf('not a date')).toBe('');
  });
});

describe('isTeamHealth asOf / live (portal#3456)', () => {
  const base = { dark: false, episodeStart: null, workers: [] };
  it('accepts asOf as a string and live as a boolean, and an answer without them', () => {
    expect(isTeamHealth({ ...base, asOf: '2026-12-18T07:12:40Z', live: false })).toBe(true);
    expect(isTeamHealth(base)).toBe(true);
  });
  it('refuses a mistyped asOf or live', () => {
    expect(isTeamHealth({ ...base, asOf: 5 })).toBe(false);
    expect(isTeamHealth({ ...base, live: 'yes' })).toBe(false);
  });
});

describe('healthFingerprint (what "the answer has not changed" means)', () => {
  const h = (over: Record<string, unknown> = {}) => ({
    dark: true,
    episodeStart: '2026-12-18T07:00:00Z',
    asOf: '2026-12-18T07:12:40Z',
    live: false,
    workers: [{ workerId: 'w1', role: 'a', oldestWakeAgeSeconds: 30 }, { workerId: 'w2', role: null, oldestWakeAgeSeconds: null }],
    ...over,
  });
  it('ignores asOf, live and the ages, which move on every read', () => {
    const later = h({ asOf: '2026-12-18T07:14:40Z', live: true, workers: [{ workerId: 'w1', role: 'a', oldestWakeAgeSeconds: 150 }, { workerId: 'w2', role: null, oldestWakeAgeSeconds: null }] });
    expect(healthFingerprint(later as never)).toBe(healthFingerprint(h() as never));
  });
  it('changes when darkness, the episode, or who has a wake changes', () => {
    const f = healthFingerprint(h() as never);
    expect(healthFingerprint(h({ dark: false }) as never)).not.toBe(f);
    expect(healthFingerprint(h({ episodeStart: '2026-12-18T08:00:00Z' }) as never)).not.toBe(f);
    expect(healthFingerprint(h({ workers: [{ workerId: 'w1', role: 'a', oldestWakeAgeSeconds: null }, { workerId: 'w2', role: null, oldestWakeAgeSeconds: null }] }) as never)).not.toBe(f);
  });
});

describe('nextRefreshDelay (back off while nothing changes)', () => {
  it('starts at the base, doubles once an answer repeats, and stops at twice the base', () => {
    expect(nextRefreshDelay(60_000, 0)).toBe(60_000);
    expect(nextRefreshDelay(60_000, 1)).toBe(120_000);
    expect(nextRefreshDelay(60_000, 2)).toBe(120_000);
    expect(nextRefreshDelay(60_000, 9)).toBe(120_000);
  });
});

describe('healthFingerprint order', () => {
  it('does not depend on the order the server lists workers in', () => {
    const w1 = { workerId: 'a', role: null, oldestWakeAgeSeconds: 5 };
    const w2 = { workerId: 'b', role: null, oldestWakeAgeSeconds: null };
    const mk = (workers: Array<{ workerId: string; role: null; oldestWakeAgeSeconds: number | null }>) => ({ dark: true, episodeStart: null, workers }) as never;
    expect(healthFingerprint(mk([w1, w2]))).toBe(healthFingerprint(mk([w2, w1])));
  });
});
