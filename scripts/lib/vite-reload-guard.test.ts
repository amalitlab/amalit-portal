import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper shared with the layout script
import { ViteReloadError, watchViteReloads } from './vite-reload-guard.mjs';

// portal#2818. The real wiring (Vite's optimizer reaching this `send`) is what
// `pnpm test:members-panel-urn-layout` runs on a cold cache; these pin the helper's rules.
function fakeServer() {
  const sent: unknown[][] = [];
  const hot = {
    send(this: unknown, ...args: unknown[]) {
      expect(this).toBe(hot);
      sent.push(args);
    },
  };
  return { server: { environments: { client: { hot } } }, hot, sent };
}

describe('watchViteReloads', () => {
  it('forwards every message to the real send, unchanged', () => {
    const { server, hot, sent } = fakeServer();
    watchViteReloads(server);
    hot.send({ type: 'full-reload', path: '*' });
    hot.send('custom:event', { a: 1 });
    expect(sent).toEqual([[{ type: 'full-reload', path: '*' }], ['custom:event', { a: 1 }]]);
  });

  it('leaves a leg alone when no full reload was sent', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'update', updates: [] });
    hot.send('custom:event', { type: 'full-reload' });
    const failure = new Error('a real failure');
    expect(reloads.explain(mark, 'leg')).toBeUndefined();
    expect(reloads.explain(mark, 'leg', failure)).toBe(failure);
  });

  it('refuses a leg that passed across a full reload', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'full-reload', path: '*' });
    const error = reloads.explain(mark, '390px light roles');
    expect(error).toBeInstanceOf(ViteReloadError);
    expect(error.message).toContain('390px light roles: Vite sent 1 full reload(s) under the mounted fixture');
    expect(error.message).toContain('optimizeDeps.include');
    expect(error.cause).toBeUndefined();
  });

  it("names the reload over the leg's own failure, and keeps that failure as the cause", () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    hot.send({ type: 'full-reload', path: '*' });
    hot.send({ type: 'full-reload', path: '*' });
    const failure = new Error('lifecycle_outside_component');
    const error = reloads.explain(mark, 'leg', failure);
    expect(error).toBeInstanceOf(ViteReloadError);
    expect(error.message).toContain('Vite sent 2 full reload(s)');
    expect(error.cause).toBe(failure);
    // Thrown by the success path and caught by the same leg: not wrapped a second time.
    expect(reloads.explain(mark, 'leg', error)).toBe(error);
  });

  // portal#3591: a navigation under an assertion, with no reload counted, is named instead of surfacing as a raw evaluate error.
  it('names a navigation under an assertion even when no full reload was counted', () => {
    const { server } = fakeServer();
    const reloads = watchViteReloads(server);
    const mark = reloads.mark();
    const failure = new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation.');
    const error = reloads.explain(mark, 'leg', failure);
    expect(error).toBeInstanceOf(ViteReloadError);
    expect(error.message).toContain('leg: the page navigated under the mounted fixture');
    expect(error.cause).toBe(failure);
    expect(reloads.explain(mark, 'leg', error)).toBe(error);
  });

  it('does not blame a later leg for an earlier reload', () => {
    const { server, hot } = fakeServer();
    const reloads = watchViteReloads(server);
    hot.send({ type: 'full-reload', path: '*' });
    expect(reloads.explain(reloads.mark(), 'next leg')).toBeUndefined();
  });

  // portal#3582: a reload while the fixture is still being opened is survived; one under an assertion is not.
  describe('openFixture', () => {
    const reload = (hot: { send: (...a: unknown[]) => void }) => hot.send({ type: 'full-reload', path: '*' });
    const NAVIGATED = 'page.evaluate: Execution context was destroyed, most likely because of a navigation.';
    // Every open below that fails on purpose stops failing past the attempts bound: without the give-up check the guard
    // would loop for ever, and this way a missing check fails the test (a value where an error was expected) and does not hang it.

    it('runs the open once and returns its value when Vite sent no reload', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const value = await reloads.openFixture(async () => (calls += 1, 'page'), { label: 'open' });
      expect(value).toBe('page');
      expect(calls).toBe(1);
    });

    it('throws the open\'s own failure, once, when no reload came with it', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      const failure = new Error('a real failure');
      let calls = 0;
      await expect(reloads.openFixture(async () => { calls += 1; throw failure; }, { label: 'open' })).rejects.toBe(failure);
      expect(calls).toBe(1);
    });

    it('opens again after a reload that broke the open, and the leg is not blamed for it', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      const mark = reloads.mark();
      let calls = 0;
      const value = await reloads.openFixture(async () => {
        calls += 1;
        if (calls === 1) { reload(hot); throw new Error('Execution context was destroyed, most likely because of navigation'); }
        return 'page';
      }, { label: 'open' });
      expect(value).toBe('page');
      expect(calls).toBe(2);
      expect(reloads.explain(mark, 'leg')).toBeUndefined();
    });

    it('discards and reopens an open that finished across a reload, since its page may run old and new chunks', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      const discarded: string[] = [];
      let calls = 0;
      const value = await reloads.openFixture(async () => { calls += 1; if (calls === 1) reload(hot); return `page ${calls}`; }, {
        label: 'open',
        discard: async (page: string) => { discarded.push(page); },
      });
      expect(value).toBe('page 2');
      expect(discarded).toEqual(['page 1']);
    });

    it('still names a reload that comes after the open, under an assertion', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      const mark = reloads.mark();
      await reloads.openFixture(async () => 'page', { label: 'open' });
      reload(hot);
      expect(reloads.explain(mark, 'leg')).toBeInstanceOf(ViteReloadError);
    });

    // CI on main failed three times on 12-21 with this error and no reload counted: the page navigated and Vite's
    // `hot.send` never saw a full-reload. A destroyed context under the open is the navigation itself.
    it('opens again after the page navigated under the open, though no reload was counted', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      const mark = reloads.mark();
      let calls = 0;
      const value = await reloads.openFixture(async () => {
        calls += 1;
        if (calls === 1) throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation.');
        return 'page';
      }, { label: 'open' });
      expect(value).toBe('page');
      expect(calls).toBe(2);
      expect(reloads.explain(mark, 'leg')).toBeUndefined();
    });

    it('gives up with the navigation named when every attempt navigates', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const failure = new Error(NAVIGATED);
      const error = await reloads.openFixture(async () => { calls += 1; if (calls > 2) return 'page'; throw failure; }, { label: '390px dark', attempts: 2 }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ViteReloadError);
      expect((error as Error).message).toContain('390px dark');
      expect((error as Error).message).toContain('2 attempts');
      expect((error as Error).cause).toBe(failure);
      expect(calls).toBe(2);
    });

    it('does not mistake other failures for a navigation', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const failure = new Error('page.evaluate: ReferenceError: x is not defined');
      await expect(reloads.openFixture(async () => { calls += 1; throw failure; }, { label: 'open' })).rejects.toBe(failure);
      expect(calls).toBe(1);
    });

    it('opens again when a reload and an unrelated error come together, on the reload alone', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const value = await reloads.openFixture(async () => {
        calls += 1;
        if (calls === 1) { reload(hot); throw new Error('something that is not a navigation'); }
        return 'page';
      }, { label: 'open' });
      expect(value).toBe('page');
      expect(calls).toBe(2);
    });

    it('keeps the leg clean across a counted reload, then a navigation, then a good open', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      const mark = reloads.mark();
      let calls = 0;
      const value = await reloads.openFixture(async () => {
        calls += 1;
        if (calls === 1) { reload(hot); return 'page 1'; }
        if (calls === 2) throw new Error('Execution context was destroyed, most likely because of a navigation.');
        return 'page 3';
      }, { label: 'open', discard: async () => {} });
      expect(value).toBe('page 3');
      expect(reloads.explain(mark, 'leg')).toBeUndefined();
      reload(hot);
      expect(reloads.explain(mark, 'leg')).toBeInstanceOf(ViteReloadError);
    });

    it('survives a discard that throws, even synchronously', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const value = await reloads.openFixture(async () => { calls += 1; if (calls === 1) reload(hot); return `page ${calls}`; }, {
        label: 'open',
        discard: () => { throw new Error('close failed'); },
      });
      expect(value).toBe('page 2');
    });

    it('discards every reloaded page it created, the last one included, when it gives up', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      const discarded: string[] = [];
      let calls = 0;
      await reloads.openFixture(async () => { calls += 1; if (calls <= 2) reload(hot); return `page ${calls}`; }, {
        label: 'open', attempts: 2, discard: async (page: string) => { discarded.push(page); },
      }).catch(() => {});
      expect(discarded).toEqual(['page 1', 'page 2']);
    });

    // Without the give-up check the loop never ends. A runaway open stops misbehaving past the bound so the check's
    // absence fails these tests (calls > attempts) rather than hanging them.
    it('stops at the attempts bound, and no later (a reload every time)', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const outcome = await reloads.openFixture(async () => { calls += 1; if (calls <= 3) reload(hot); return `page ${calls}`; }, { label: 'open', attempts: 3 }).catch((e: unknown) => e);
      expect(outcome).toBeInstanceOf(ViteReloadError);
      expect(calls).toBe(3);
    });

    it('stops at the attempts bound, and no later (a navigation every time)', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const outcome = await reloads.openFixture(async () => {
        calls += 1;
        if (calls <= 2) throw new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation.');
        return 'page';
      }, { label: 'open', attempts: 2 }).catch((e: unknown) => e);
      expect(outcome).toBeInstanceOf(ViteReloadError);
      expect(calls).toBe(2);
    });

    it('words the give-up for a navigation with no reload without blaming dependency re-optimisation', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const error = await reloads.openFixture(async () => { calls += 1; if (calls <= 2) throw new Error(NAVIGATED); return 'page'; }, { label: 'leg', attempts: 2 }).catch((e: unknown) => e);
      expect((error as Error).message).toContain('Vite sent no full reload');
      expect((error as Error).message).not.toContain('optimizeDeps');
    });

    it('keeps the re-optimisation advice when a reload was counted on an earlier attempt and later ones only navigated', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const error = await reloads.openFixture(async () => {
        calls += 1;
        if (calls === 1) { reload(hot); return 'page'; }
        if (calls === 2) throw new Error(NAVIGATED);
        return 'page';
      }, { label: 'leg', attempts: 2 }).catch((e: unknown) => e);
      expect((error as Error).message).toContain('optimizeDeps.include');
    });

    it('words the give-up for counted reloads with the re-optimisation advice', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const error = await reloads.openFixture(async () => { calls += 1; if (calls <= 2) reload(hot); return 'page'; }, { label: 'leg', attempts: 2 }).catch((e: unknown) => e);
      expect((error as Error).message).toContain('optimizeDeps.include');
    });

    it('refuses attempts that is not a whole number of 1 or more', async () => {
      const { server } = fakeServer();
      const reloads = watchViteReloads(server);
      await expect(reloads.openFixture(async () => 'page', { label: 'open', attempts: 0 })).rejects.toThrow(RangeError);
    });

    it('gives up with the reload named when every attempt is reloaded', async () => {
      const { server, hot } = fakeServer();
      const reloads = watchViteReloads(server);
      let calls = 0;
      const error = await reloads.openFixture(async () => { calls += 1; if (calls <= 3) reload(hot); return 'page'; }, { label: '390px light', attempts: 3 }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ViteReloadError);
      expect((error as Error).message).toContain('390px light');
      expect((error as Error).message).toContain('3 attempts');
      expect(calls).toBe(3);
    });
  });
});
