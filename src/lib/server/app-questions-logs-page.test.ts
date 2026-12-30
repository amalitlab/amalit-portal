/**
 * portal#3735: an App's question logs are read through `questionLogsPage`, to the end. The old field refused a list past its cap;
 * the page reaches every log, and a refused, null or empty answer reads as it did.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphQLClient } from 'graphql-request';
import { readAppQuestionLogs } from './app-questions';
import { APP_QUESTION_LOGS_QUERY } from './queries';

const request = vi.fn();
const client = { request } as unknown as GraphQLClient;
const gqlError = (code: string) => ({ response: { errors: [{ message: code, extensions: { code } }] } });

beforeEach(() => {
  request.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const serve = (n: number) =>
  request.mockImplementation(async (_q: string, v: { limit: number; offset: number }) => {
    const take = Math.min(v.limit, Math.max(0, n - v.offset));
    return { questionLogsPage: { items: Array.from({ length: take }, (_, i) => ({ id: `l${v.offset + i}` })), total: n, hasMore: v.offset + take < n } };
  });

describe('readAppQuestionLogs (portal#3735)', () => {
  it('reads questionLogsPage for the App, at the page cap', async () => {
    serve(2);
    await readAppQuestionLogs(client, 'app-1');
    expect(APP_QUESTION_LOGS_QUERY).toContain('questionLogsPage(appRef: $appRef, limit: $limit, offset: $offset)');
    expect(request.mock.calls[0]).toEqual([APP_QUESTION_LOGS_QUERY, { appRef: 'app-1', limit: 200, offset: 0 }]);
  });

  it.each([[0], [1], [20], [21], [200], [201], [450]])('a list of %i logs renders fully', async (n) => {
    serve(n);
    const r = await readAppQuestionLogs(client, 'app-1');
    expect(r.kind === 'ok' && r.value).toHaveLength(n);
  });

  it('a refused read is not-participant, as before', async () => {
    request.mockRejectedValueOnce(gqlError('APP_NOT_FOUND'));
    expect(await readAppQuestionLogs(client, 'app-1')).toEqual({ kind: 'not-participant' });
  });

  it('a later page that fails is a failed read, never the logs so far', async () => {
    request.mockResolvedValueOnce({ questionLogsPage: { items: Array.from({ length: 200 }, (_, i) => ({ id: `l${i}` })), total: 250, hasMore: true } });
    request.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    expect(await readAppQuestionLogs(client, 'app-1')).toEqual({ kind: 'failed' });
  });
});
