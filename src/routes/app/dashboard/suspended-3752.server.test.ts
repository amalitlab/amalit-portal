/**
 * portal#3752: a suspended person's /app/dashboard answered HTTP 200 with the suspended page, while every other /app
 * page answered 403. The dashboard load returns streamed promises, and once a load's data holds one SvelteKit sends
 * the response without the status it rendered. The app layout is what resolves the suspension, so the load re-throws
 * the layout's refusal (`parent()`) before it returns. These pins cover the streamed-load class; the layout-only class
 * is pinned by `../layout.server.suspended-3746.test.ts` and the action class by the #3753 tests.
 */
import { error } from '@sveltejs/kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from './+page.server';
import { suspendedErrorBody } from '$lib/suspension';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(() => new Promise(() => {}));
});

/** What the app layout throws for a suspended person (`src/routes/app/+layout.server.ts`). */
function refusal(): unknown {
  try {
    error(403, suspendedErrorBody());
  } catch (e) {
    return e;
  }
  throw new Error('error() did not throw');
}

describe('dashboard load: a suspended person (#3752)', () => {
  it('rejects with the layout\'s 403 and the code, and returns no streamed data to render without a status', async () => {
    const thrown = refusal();
    const parent = async () => {
      throw thrown;
    };
    const result = await Promise.resolve(load({ locals: { token: 't' }, parent } as never)).then(
      (value) => ({ value }),
      (e: unknown) => ({ rejected: e }),
    );
    expect(result).not.toHaveProperty('value');
    expect((result as { rejected: unknown }).rejected).toBe(thrown);
    expect((result as { rejected: { status: number; body: unknown } }).rejected).toMatchObject({
      status: 403,
      body: { code: 'ACCOUNT_SUSPENDED' },
    });
  });

  it('leaves nothing unhandled when it abandons the streamed requests it had started', async () => {
    const unhandled: unknown[] = [];
    const on = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', on);
    try {
      request.mockRejectedValue(new Error('suspended'));
      const parent = async () => {
        throw refusal();
      };
      await expect(load({ locals: { token: 't' }, parent } as never)).rejects.toMatchObject({ status: 403 });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', on);
    }
  });
});

describe('dashboard load: a person who is not suspended (#3752)', () => {
  it('still returns the two streamed promises, and its two requests start before the layout has answered', async () => {
    let release: (v: Record<string, unknown>) => void = () => {};
    const parent = () => new Promise<Record<string, unknown>>((resolve) => (release = resolve));
    const pending = Promise.resolve(load({ locals: { token: 't' }, parent } as never));
    await new Promise((resolve) => setTimeout(resolve, 10));
    // No waterfall: both reads are in flight while the layout is still running.
    expect(request).toHaveBeenCalledTimes(2);
    release({});
    const data = (await pending) as { dashboard: unknown; widgetData: unknown };
    expect(data.dashboard).toBeInstanceOf(Promise);
    expect(data.widgetData).toBeInstanceOf(Promise);
    // And, once it has settled, the load asked for nothing beyond those two (a chained request would show here).
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
