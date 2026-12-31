/**
 * portal#3778 (amalit-server#9642, hrn:node:hadronmemory.com:specs:cor:dmo:140:09): a question's link is its node's page, which the asker of a private
 * question cannot open (`Question.node` is null for them). So one link serves both people: when the server finds nothing for this person at a
 * node's URN, the route asks `question(ref:)` with the same URN, and sends the asker, and only a private question's asker, to /app/questions/<id>.
 * Gate (Xabat) and acceptance (Victor): the second read runs only after a first read found nothing; "not found" is identical for everyone else;
 * a failed second read is a failure, never "not found", with no question text in a log; none of it under impersonation; the target is built from
 * the id the server returns; the redirect is a no-store 303.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { RESOLVE_URN_QUERY } from '$lib/server/queries';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: (...a: unknown[]) => request(...a) }) }));
const warn = vi.spyOn(console, 'warn');
const error = vi.spyOn(console, 'error');
const log = vi.spyOn(console, 'log');

const NODE = 'hrn:node:acme.com:alice-space:questions:Q7';
const TITLE = 'Should I tell Dana about the layoff list?';
beforeEach(() => {
  request.mockReset();
  for (const s of [warn, error, log]) s.mockReset().mockImplementation(() => {});
});

const gqlError = (code: string) =>
  new ClientError({ status: 200, headers: new Headers(), errors: [{ message: 'm', extensions: { code } }] } as never, { query: 'q' });

type Out = { status: number; location?: string; body?: unknown; headers: Record<string, string> };
async function run(urn: string, over: Record<string, unknown> = {}): Promise<Out> {
  const setHeaders = vi.fn();
  const { load } = await import('./+page.server');
  const e = { params: { urn }, parent: async () => ({}), url: new URL(`http://localhost/app/u/${urn}`), setHeaders, locals: { user: { id: 'u1' }, token: 'tok' }, ...over };
  const headers = () => Object.assign({}, ...setHeaders.mock.calls.map((c) => c[0]));
  try {
    await (load as unknown as (e: unknown) => Promise<unknown>)(e);
  } catch (x) {
    const t = x as { status: number; location?: string; body?: unknown };
    return { status: t.status, location: t.location, body: t.body, headers: headers() };
  }
  throw new Error('load returned instead of redirecting or throwing');
}

/** The server: `resolveUrn` answers `first`, `question(ref:)` answers `second`. Either is a value, or an Error to throw. */
function server(first: unknown, second: unknown) {
  request.mockImplementation(async (doc: string) => {
    if (doc === RESOLVE_URN_QUERY) {
      if (first instanceof Error) throw first;
      return { resolveUrn: first };
    }
    if (!/PrivateQuestionRoute/.test(String(doc))) return { publicOrganization: null };
    if (second instanceof Error) throw second;
    return { question: second };
  });
}
const secondReads = () => request.mock.calls.filter((c) => /PrivateQuestionRoute/.test(String(c[0])));
const FOUND = { kind: 'node', id: 'n1', memoryId: 'm1', organizationId: null };

describe('the same link for the member and the asker (acceptance 1)', () => {
  it('sends the asker of a private question to their page, by the question’s id', async () => {
    server(null, { id: 'q-123', private: true });
    const out = await run(NODE);
    expect(out.location).toBe('/app/questions/q-123');
  });

  it('is a 303, never 301 or 308 (gate 1; the no-store is pinned in hooks-resolver-nostore-3778.test.ts)', async () => {
    server(null, { id: 'q-123', private: true });
    expect((await run(NODE)).status).toBe(303);
  });

  it('does the same when the first read answers the server’s not-found code instead of null', async () => {
    server(gqlError('NODE_NOT_FOUND'), { id: 'q-123', private: true });
    expect((await run(NODE)).location).toBe('/app/questions/q-123');
  });

  it('leaves the member alone: a node the first read finds is the node page, with no second read (acceptance 4, gate 2)', async () => {
    server(FOUND, { id: 'q-123', private: true });
    const out = await run(NODE);
    expect(out.location).toBe('/app/memories/m1/nodes/n1');
    expect(secondReads()).toEqual([]);
  });
});

describe('everyone else gets today’s not-found (acceptance 2, 3, 4; gate 3)', () => {
  it('reads the same for a stranger, a manager, an admin and an ended asker as for a URN that does not exist', async () => {
    server(null, null);
    const missing = await run(NODE);
    const refusals = ['QUESTION_NOT_FOUND', 'NOT_FOUND', 'FORBIDDEN', 'PERMISSION_DENIED'];
    for (const code of refusals) {
      server(null, gqlError(code));
      const out = await run(NODE);
      expect(out.status, code).toBe(404);
      expect(JSON.stringify(out.body), code).toBe(JSON.stringify(missing.body));
    }
    expect(missing.status).toBe(404);
    expect(JSON.stringify(missing.body)).not.toMatch(/private/i);
  });

  it('shows an ordinary question’s URN the same not-found, so the page says nothing about what it is', async () => {
    server(null, { id: 'q-9', private: false });
    const out = await run(NODE);
    server(null, null);
    expect(out.status).toBe(404);
    expect(JSON.stringify(out.body)).toBe(JSON.stringify((await run(NODE)).body));
  });

  it('a URN that is not a node’s makes no second read', async () => {
    for (const urn of ['hrn:user:nobody', 'hrn:org:acme.com:nothing', 'hrn:mem:acme.com:nothing', 'hrn:agenttask:acme.com:team:AT1.2']) {
      request.mockReset();
      server(null, { id: 'q-1', private: true });
      expect((await run(urn)).status, urn).toBe(404);
      expect(secondReads(), urn).toEqual([]);
    }
  });
});

describe('a failed second read (acceptance 5, gate 4)', () => {
  it('is a failure, not “not found”, and no log line carries a title or a question', async () => {
    server(null, Object.assign(new Error(`down while reading ${TITLE}`), { response: { errors: [{ message: TITLE }] } }));
    const out = await run(NODE);
    expect(out.status).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(out.body ?? '')).not.toContain('layoff');
    for (const s of [warn, error, log]) expect(JSON.stringify(s.mock.calls)).not.toContain('layoff');
  });

  it('asks for the id and the flag and nothing else: no title, no text, no node', async () => {
    server(null, { id: 'q-1', private: true });
    await run(NODE);
    const doc = String(secondReads()[0][0]);
    expect(doc).toMatch(/question\(ref: \$ref\)/);
    expect(doc).toMatch(/\bid\b[\s\S]*\bprivate\b/);
    expect(doc).not.toMatch(/\b(title|background|node|answer)\b/);
    expect(secondReads()[0][1]).toEqual({ ref: NODE });
  });
});

describe('impersonation (acceptance 7, gate 5)', () => {
  it('makes no second read at all, so the link never opens the asker’s page', async () => {
    server(null, { id: 'q-123', private: true });
    const out = await run(NODE, { locals: { user: { id: 'u1' }, token: 'tok', impersonation: { id: 'u1' } } });
    expect(out.status).toBe(404);
    expect(secondReads()).toEqual([]);
  });
});

describe('the target (acceptance 6, gate 6)', () => {
  it('is built from the id the server returns, never from the URN or the query', async () => {
    server(null, { id: 'q-123', private: true });
    const out = await run(NODE, { url: new URL(`http://localhost/app/u/${NODE}?next=https://evil.example`) });
    expect(out.location).toBe('/app/questions/q-123');
  });

  it.each(['../../app/admin', 'q/../../x', 'https://evil.example', '//evil.example', 'q?x=1', 'q#f', '', 'a b'])('a hostile id %j opens nothing: the same not-found', async (hostile) => {
    server(null, { id: hostile, private: true });
    const out = await run(NODE);
    expect(out.status).toBe(404);
    expect(out.location).toBeUndefined();
  });
});

describe('a second read the server rejects, and one that needs a sign-in', () => {
  it.each(['BAD_USER_INPUT', 'GRAPHQL_VALIDATION_FAILED'])('%s is the same not-found as a URN that does not exist', async (code) => {
    server(null, null);
    const missing = await run(NODE);
    server(null, gqlError(code));
    const out = await run(NODE);
    expect(out.status).toBe(404);
    expect(JSON.stringify(out.body)).toBe(JSON.stringify(missing.body));
  });

  it.each(['UNAUTHENTICATED', 'SESSION_EXPIRED'])('%s sends the reader to sign in and back to this link, as the first read does', async (code) => {
    server(null, gqlError(code));
    const out = await run(NODE, { url: new URL(`http://localhost/app/u/${NODE}?tab=x`) });
    expect(out.status).toBe(303);
    expect(out.location).toMatch(/^\/signin\?redirect=/);
    expect(decodeURIComponent(out.location!)).toContain('?tab=x');
  });

  it('a first read that errors with an unmapped code is a failure and makes no second read', async () => {
    server(gqlError('INTERNAL_SERVER_ERROR'), { id: 'q-123', private: true });
    const out = await run(NODE);
    expect(out.status).toBeUndefined(); // neither a not-found nor a redirect: the error reaches the framework
    expect(secondReads()).toEqual([]);
  });
});
