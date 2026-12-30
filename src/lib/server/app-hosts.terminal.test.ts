/**
 * portal#3290 — the host context that tells a report from a host the worker left from a live one.
 * Each read is classified on its own: a failure is `unknown`, which keeps today's label.
 */
import { describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { loadTerminalHostContext } from './app-hosts';

type Resp = unknown | Error;
const gqlErr = (code: string) => Object.assign(new Error(code), { response: { errors: [{ message: code, extensions: { code } }] } });
function client(handlers: { setup?: Resp; lists?: Resp; sweep?: Record<string, Resp> }) {
  return {
    request: vi.fn(async (doc: string, vars: { hostId?: string }) => {
      const r = doc.includes('hostSweepRuns') ? handlers.sweep?.[vars.hostId!] : doc.includes('hostSetup') ? handlers.setup : handlers.lists;
      if (r instanceof Error) throw r;
      return r;
    }),
  } as unknown as GraphQLClient & { request: ReturnType<typeof vi.fn> };
}
const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('loadTerminalHostContext', () => {
  it('SERVER source: assignments decide, and registrations are not read', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [{ hostId: 'm1-qa', workerId: 'w1' }] } }, sweep: { orca1: { hostSweepRunsPage: { total: 1 } } } });
    const r = await loadTerminalHostContext(c, 'app', ['orca1']);
    expect(r.assigned).toEqual({ w1: ['m1-qa'] });
    expect(r.sweep).toEqual({ orca1: 'ran' });
    expect(c.request.mock.calls.some(([d]) => String(d).includes('hostRegistrations'))).toBe(false);
  });

  it('HOST source: the registrations’ lists decide', async () => {
    const c = client({
      setup: { hostSetup: { source: 'HOST', assignments: [{ hostId: 'orca1', workerId: 'stale' }] } },
      lists: { hostRegistrations: [{ hostId: 'm1-qa', workers: [{ workerId: 'w1' }] }, { hostId: 'orca1', workers: [{ workerId: 'w2' }] }] },
    });
    expect((await loadTerminalHostContext(c, 'app', [])).assigned).toEqual({ w1: ['m1-qa'], w2: ['orca1'] });
  });

  it('HOST_NOT_FOUND for a host is "no run recorded", not a failure', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [] } }, sweep: { gone: gqlErr('HOST_NOT_FOUND'), none: { hostSweepRunsPage: { total: 0 } } } });
    expect((await loadTerminalHostContext(c, 'app', ['gone', 'none'])).sweep).toEqual({ gone: 'none', none: 'none' });
  });

  it('a refused or failed read is unknown, never a guess, and never throws', async () => {
    quiet();
    const c = client({ setup: gqlErr('FORBIDDEN'), sweep: { a: gqlErr('FORBIDDEN'), b: new Error('boom') } });
    const r = await loadTerminalHostContext(c, 'app', ['a', 'b']);
    expect(r.assigned).toBeNull();
    expect(r.sweep).toEqual({ a: 'unknown', b: 'unknown' });
  });

  it('a HOST source whose registrations cannot be read leaves assignments unknown', async () => {
    quiet();
    const c = client({ setup: { hostSetup: { source: 'HOST', assignments: [] } }, lists: gqlErr('FORBIDDEN') });
    expect((await loadTerminalHostContext(c, 'app', [])).assigned).toBeNull();
  });

  it('a source this build has never seen is unknown, not SERVER', async () => {
    const c = client({ setup: { hostSetup: { source: 'FUTURE', assignments: [{ hostId: 'x', workerId: 'w1' }] } } });
    expect((await loadTerminalHostContext(c, 'app', [])).assigned).toBeNull();
  });

  // portal#3735: whether a host ran at all is a count, so the read asks for none of the rows (`limit: 0`) and says `ran` on a host with a thousand runs.
  it('asks the sweep page for the count only', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [] } }, sweep: { busy: { hostSweepRunsPage: { total: 1200 } } } });
    const r = await loadTerminalHostContext(c, 'app', ['busy']);
    expect(r.sweep).toEqual({ busy: 'ran' });
    const sweepCalls = c.request.mock.calls.filter(([d]) => String(d).includes('hostSweepRunsPage('));
    expect(sweepCalls).toHaveLength(1);
    expect(String(sweepCalls[0][0])).toMatch(/hostSweepRunsPage\(appRef: \$appRef, hostId: \$hostId, limit: 0\)\s*{\s*total\s*}/);
    expect(String(sweepCalls[0][0])).not.toMatch(/hostSweepRuns\(/);
  });

  it('asks about each reporting host once', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [] } }, sweep: { a: { hostSweepRunsPage: { total: 0 } } } });
    await loadTerminalHostContext(c, 'app', ['a', 'a', 'a']);
    expect(c.request.mock.calls.filter(([d]) => String(d).includes('hostSweepRuns'))).toHaveLength(1);
  });

  it('a malformed sweep answer is unknown, never a run list', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [] } }, sweep: {
      a: { hostSweepRunsPage: 'bad' }, b: { hostSweepRunsPage: {} }, c: { hostSweepRunsPage: null }, d: { hostSweepRunsPage: { total: 1 } },
      e: { hostSweepRunsPage: { total: '3' } }, f: { hostSweepRunsPage: { total: -1 } }, g: { hostSweepRunsPage: { total: 1.5 } }, h: { hostSweepRunsPage: { total: null } },
      i: { hostSweepRuns: [{ id: 'r' }] },
    } });
    expect((await loadTerminalHostContext(c, 'app', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])).sweep).toEqual({ a: 'unknown', b: 'unknown', c: 'unknown', d: 'ran', e: 'unknown', f: 'unknown', g: 'unknown', h: 'unknown', i: 'unknown' });
  });

  it('a worker id like "constructor" does not break the assignment read', async () => {
    const c = client({ setup: { hostSetup: { source: 'SERVER', assignments: [{ hostId: 'h', workerId: 'constructor' }, { hostId: 'h2', workerId: '__proto__' }] } } });
    const r = await loadTerminalHostContext(c, 'app', []);
    expect(r.assigned).not.toBeNull();
    expect(Object.hasOwn(r.assigned!, 'constructor') ? r.assigned!['constructor'] : null).toEqual(['h']);
  });
});
