/**
 * portal#3308 — the cast dialog's preview endpoint.
 *
 * The gate's build condition: the preview MUST carry the cast's team choice
 * (`reportsTo` or `noTeam: true`) and its instruction, or the server refuses
 * WORKER_TEAM_CHOICE_REQUIRED, and a preview that always failed would hide every
 * warning. So the preview and the cast are built by ONE function
 * (`castRequestVariables`), and these pins hold the two to the same variables.
 *
 *  - no session: the repo's 401, and no read attempted;
 *  - the preview sends the cast's exact arm, the other key ABSENT (presence is
 *    what the server reads), and no instruction key because the cast sends none;
 *  - a complete answer comes back as `{ kind: 'ok', name, nameWarning }`;
 *  - a refused, hung or thrown preview is `{ kind: 'failed' }` with status 200 and
 *    no server text, so the page can show nothing and still let the cast go on;
 *  - a request the cast itself would refuse (no agent, no name, head without a
 *    head) asks the server nothing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CAST_WORKER_PREVIEW_QUERY } from '$lib/server/queries';
import { castRequestVariables } from '../cast-request';

const h = vi.hoisted(() => {
  const requests: { document: string; variables: Record<string, unknown> }[] = [];
  const answer: { mode: 'ok' | 'throw' | 'hang'; preview: Record<string, unknown> } = {
    mode: 'ok',
    preview: { name: 'Steve', nameWarning: null },
  };
  return { requests, answer };
});

vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: (document: string, variables: Record<string, unknown> = {}) => {
      h.requests.push({ document, variables });
      if (h.answer.mode === 'hang') return new Promise<never>(() => {});
      if (h.answer.mode === 'throw') return Promise.reject(new Error('INTERNAL_SERVER_ERROR: production text'));
      return Promise.resolve({ castWorkerPreview: h.answer.preview });
    },
  }),
}));

beforeEach(() => {
  h.requests.length = 0;
  h.answer.mode = 'ok';
  h.answer.preview = { name: 'Steve', nameWarning: null };
});

async function get(query: Record<string, string>, locals: Record<string, unknown> = { token: 't', user: { id: 'u1' } }) {
  const { GET } = await import('./+server');
  const url = new URL('http://localhost/app/apps/a1/cast-preview');
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = (await GET({ params: { appId: 'a1' }, locals, url } as unknown as Parameters<typeof GET>[0])) as Response;
  return { status: res.status, body: await res.json() };
}

describe('GET /app/apps/[appId]/cast-preview (portal#3308)', () => {
  it('refuses with 401 and asks the server nothing when there is no session', async () => {
    const { status } = await get({ agentId: 'ag1', name: 'steve', reporting: 'none' }, {});
    expect(status).toBe(401);
    expect(h.requests).toHaveLength(0);
  });

  it('carries the No team arm and nothing of the head arm', async () => {
    await get({ agentId: 'ag1', name: 'steve', reporting: 'none', reportsTo: 'w-left-over' });
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]!.document).toBe(CAST_WORKER_PREVIEW_QUERY);
    expect(h.requests[0]!.variables).toStrictEqual({ appRef: 'a1', agentRef: 'ag1', name: 'steve', noTeam: true });
  });

  it('carries the head arm and nothing of noTeam', async () => {
    await get({ agentId: 'ag1', name: 'steve', reporting: 'head', reportsTo: 'w9' });
    expect(h.requests[0]!.variables).toStrictEqual({ appRef: 'a1', agentRef: 'ag1', name: 'steve', reportsTo: 'w9' });
  });

  it('sends exactly what the cast sends, instruction included (the cast sends none)', async () => {
    for (const data of [
      { agentId: 'ag1', name: 'Steve', reporting: 'none' as const, reportsTo: '' },
      { agentId: 'ag1', name: 'Steve', reporting: 'head' as const, reportsTo: 'w9' },
    ]) {
      h.requests.length = 0;
      await get({ agentId: data.agentId, name: data.name, reporting: data.reporting, reportsTo: data.reportsTo });
      expect(h.requests[0]!.variables).toStrictEqual(castRequestVariables('a1', data));
      expect(h.requests[0]!.variables).toStrictEqual(
        data.reporting === 'none'
          ? { appRef: 'a1', agentRef: 'ag1', name: 'Steve', noTeam: true }
          : { appRef: 'a1', agentRef: 'ag1', name: 'Steve', reportsTo: 'w9' },
      );
      expect('instruction' in h.requests[0]!.variables).toBe(false);
    }
  });

  it('answers the final name and the warning the server gave', async () => {
    h.answer.preview = { name: 'steve', nameWarning: 'All lower case.' };
    const { status, body } = await get({ agentId: 'ag1', name: 'steve', reporting: 'none' });
    expect(status).toBe(200);
    expect(body).toStrictEqual({ kind: 'ok', name: 'steve', nameWarning: 'All lower case.' });
  });

  it('answers a null warning as no warning', async () => {
    const { body } = await get({ agentId: 'ag1', name: 'Steve', reporting: 'none' });
    expect(body).toStrictEqual({ kind: 'ok', name: 'Steve', nameWarning: null });
  });

  it.each(['throw', 'hang'] as const)('a %s preview is failed, status 200, no server text', async (mode) => {
    h.answer.mode = mode;
    vi.useFakeTimers();
    const pending = get({ agentId: 'ag1', name: 'steve', reporting: 'none' });
    await vi.advanceTimersByTimeAsync(20_000);
    const { status, body } = await pending;
    vi.useRealTimers();
    expect(status).toBe(200);
    expect(body).toStrictEqual({ kind: 'failed' });
  });

  it.each([
    ['no agent', { name: 'steve', reporting: 'none' }],
    ['no name', { agentId: 'ag1', name: '  ', reporting: 'none' }],
    ['head without a head', { agentId: 'ag1', name: 'steve', reporting: 'head', reportsTo: '' }],
    ['no reporting choice', { agentId: 'ag1', name: 'steve' }],
  ])('%s: asks the server nothing', async (_, query) => {
    const { status, body } = await get(query as Record<string, string>);
    expect(status).toBe(200);
    expect(body).toStrictEqual({ kind: 'failed' });
    expect(h.requests).toHaveLength(0);
  });
});
