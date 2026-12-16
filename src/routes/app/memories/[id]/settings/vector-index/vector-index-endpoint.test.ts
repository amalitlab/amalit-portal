/**
 * portal#3372 — the endpoint the settings page reads the index counts from after a retry or a scan. It is the loader's
 * own read: the viewer's token, the server's null for a reader who may not manage the memory, and a failed read that
 * says "unavailable" and never counts.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
const tokens: unknown[] = [];
vi.mock('$lib/server/api', () => ({ gqlClient: (token?: unknown) => { tokens.push(token); return { request }; } }));

import { GET } from './+server';

const call = (locals: Record<string, unknown>, id = 'mem-1') => GET({ params: { id }, locals } as never) as Promise<Response>;
beforeEach(() => { request.mockReset(); tokens.length = 0; vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('GET settings/vector-index', () => {
  it('answers the counts the server returned, read with the viewer’s own token and the route’s memory', async () => {
    const value = { indexed: 4, waiting: 3, failed: 0, lastError: null, lastErrorAt: null };
    request.mockResolvedValue({ memory: { vectorIndex: value } });
    const res = await call({ token: 'tok' });
    expect(await res.json()).toEqual({ status: 'ok', value });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(tokens).toEqual(['tok']);
    expect(request.mock.calls[0]![1]).toEqual({ ref: 'mem-1' });
  });

  it('answers ok with a null value when the server answers null (a reader who may not manage the memory)', async () => {
    request.mockResolvedValue({ memory: { vectorIndex: null } });
    expect(await (await call({ token: 'tok' })).json()).toEqual({ status: 'ok', value: null });
  });

  it('answers unavailable, not zeros, when the read fails', async () => {
    request.mockRejectedValue(new Error('boom'));
    expect(await (await call({ token: 'tok' })).json()).toEqual({ status: 'unavailable' });
  });

  it('answers unavailable for a memory the server did not return', async () => {
    request.mockResolvedValue({ memory: null });
    expect(await (await call({ token: 'tok' })).json()).toEqual({ status: 'unavailable' });
  });

  it('refuses a request with no session, and makes no read', async () => {
    const res = await call({});
    expect(res.status).toBe(401);
    expect(request).not.toHaveBeenCalled();
  });
});
