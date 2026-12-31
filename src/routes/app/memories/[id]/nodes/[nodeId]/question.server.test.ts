/**
 * portal#2234 (Questions P1) — the node page's question loader branch and its
 * three form actions. The server (hadron-server#4427) judges who may answer;
 * the portal sends the revision it showed and maps refusals by known code.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ClientError } from 'graphql-request';
import { NODE_ANCESTORS_QUERY, NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, QUESTION_BY_REF_QUERY, QUESTION_CARD_FIELDS, QUESTION_LOG_SIBLINGS_QUERY } from '$lib/server/queries';
import { selectsFieldPath } from '$lib/test/graphql-selection';
import { questionRefusal } from '$lib/questions/refusal';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'q', name: 'q', revision: 4, nodeType: 'info', role: 'question',
  alias: null, description: null, content: null, tokens: null, tags: [], seq: null, data: null, ownerRepo: null,
  isRunnable: null, createdAt: '', updatedAt: '', outgoingEdges: [], incomingEdges: [],
};
const QUESTION = { id: 'q-1', code: 'Q1', title: 'Which?', state: 'OPEN', revSeq: 7, viewerMayAnswer: true, options: [] };

function gqlError(code: string, message = 'server prose with secrets') {
  return new ClientError({ errors: [{ message, extensions: { code } }] as never, status: 200, headers: new Headers() } as never, { query: '' });
}
function serve(node: Record<string, unknown>, question: () => unknown) {
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === QUESTION_BY_REF_QUERY) return question();
    return { memories: { items: [], total: 0 } };
  });
}
function loadEvent() {
  return {
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok' },
    url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk'),
    parent: vi.fn().mockResolvedValue({
      graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'q' }], graph: { urn: 'hrn:mem:acme.com:mem-a' }, isConsumerMode: false, activeOrgId: 'org-1',
    }),
  } as never;
}
const questionCalls = () => mockRequest.mock.calls.filter(([d]) => d === QUESTION_BY_REF_QUERY);

describe('question loader', () => {
  it('reads the card only for a node whose role is question, and returns it ok', async () => {
    serve(NODE, () => ({ question: QUESTION }));
    const { load } = await import('./+page.server');
    const data = (await load(loadEvent())) as unknown as { question: unknown };
    expect(data.question).toEqual({ kind: 'ok', value: { ...QUESTION, viewerId: null, impersonating: false } });
    expect(questionCalls()[0][1]).toEqual({ ref: 'leaf-pk' });
  });
  it('carries who is looking, and whether as someone else, onto the card (the badge and withdraw gates read it)', async () => {
    serve(NODE, () => ({ question: QUESTION }));
    const { load } = await import('./+page.server');
    const ev = loadEvent() as unknown as { locals: Record<string, unknown> };
    ev.locals = { token: 'tok', user: { id: 'u-1' }, impersonation: { by: 'admin' } };
    const data = (await load(ev as never)) as unknown as { question: { value: { viewerId: string; impersonating: boolean } } };
    expect(data.question.value.viewerId).toBe('u-1');
    expect(data.question.value.impersonating).toBe(true);
  });
  it('makes no question request for any other role', async () => {
    serve({ ...NODE, role: 'spec' }, () => ({ question: QUESTION }));
    const { load } = await import('./+page.server');
    const data = (await load(loadEvent())) as unknown as { question: unknown };
    expect(data.question).toBeNull();
    expect(questionCalls()).toHaveLength(0);
  });
  it('a throwing read is failed, never an empty card', async () => {
    serve(NODE, () => { throw new Error('boom'); });
    const { load } = await import('./+page.server');
    expect(((await load(loadEvent())) as unknown as { question: unknown }).question).toEqual({ kind: 'failed' });
  });
  it('a null question for a node the page loaded is failed', async () => {
    serve(NODE, () => ({ question: null }));
    const { load } = await import('./+page.server');
    expect(((await load(loadEvent())) as unknown as { question: unknown }).question).toEqual({ kind: 'failed' });
  });
});

type Action = (ev: never) => Promise<unknown>;
async function act(name: string, fields: Record<string, string>, locals: Record<string, unknown> = { token: 'tok' }) {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  const ev = {
    request: new Request('http://localhost/x', { method: 'POST', body }),
    params: { id: 'mem-A', nodeId: 'leaf-pk' }, locals, url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk'),
  } as never;
  return (actions as unknown as Record<string, Action>)[name](ev) as Promise<{ status?: number; data?: Record<string, unknown>; kind?: string; ok?: boolean }>;
}
const writes = () => mockRequest.mock.calls;

describe('answerQuestion', () => {
  it('one click sends the option, the revision and via PORTAL', async () => {
    mockRequest.mockResolvedValue({ answerQuestion: QUESTION });
    const r = await act('answerQuestion', { optionKey: 'A', revision: '7' });
    expect(r).toMatchObject({ kind: 'answerQuestion', ok: true });
    expect(writes()[0][1]).toEqual({ ref: 'leaf-pk', expectedRevision: 7, input: { optionKey: 'A', via: 'PORTAL' } });
  });
  it('text only sends text and no optionKey', async () => {
    mockRequest.mockResolvedValue({ answerQuestion: QUESTION });
    await act('answerQuestion', { text: '  hello  ', revision: '7' });
    expect(writes()[0][1]).toEqual({ ref: 'leaf-pk', expectedRevision: 7, input: { text: 'hello', via: 'PORTAL' } });
  });
  it('neither option nor text fails 400 with no request', async () => {
    const r = await act('answerQuestion', { text: '   ', revision: '7' });
    expect(r.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
  it('a missing or malformed revision fails 400 with no request', async () => {
    expect((await act('answerQuestion', { optionKey: 'A' })).status).toBe(400);
    expect((await act('answerQuestion', { optionKey: 'A', revision: 'x' })).status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
});

describe('retractQuestionAnswer and withdrawQuestion', () => {
  it('a retraction sends via PORTAL, and the reason only when one was given', async () => {
    mockRequest.mockResolvedValue({ retractQuestionAnswer: QUESTION });
    await act('retractQuestionAnswer', { revision: '7' });
    expect(writes()[0][1]).toEqual({ ref: 'leaf-pk', expectedRevision: 7, via: 'PORTAL' });
    await act('retractQuestionAnswer', { revision: '7', reason: 'wrong one' });
    expect(writes()[1][1]).toEqual({ ref: 'leaf-pk', expectedRevision: 7, via: 'PORTAL', reason: 'wrong one' });
  });
  it('a withdrawal requires a reason', async () => {
    mockRequest.mockResolvedValue({ withdrawQuestion: QUESTION });
    expect((await act('withdrawQuestion', { revision: '7' })).status).toBe(400);
    expect(writes()).toHaveLength(0);
    await act('withdrawQuestion', { revision: '7', reason: 'moot' });
    expect(writes()[0][1]).toEqual({ ref: 'leaf-pk', expectedRevision: 7, reason: 'moot' });
  });
});

describe('every action', () => {
  for (const name of ['answerQuestion', 'retractQuestionAnswer', 'withdrawQuestion']) {
    it(`${name}: impersonation fails 403 with no request`, async () => {
      const r = await act(name, { optionKey: 'A', revision: '7', reason: 'x' }, { token: 'tok', impersonation: { userId: 'u' } });
      expect(r.status).toBe(403);
      expect(writes()).toHaveLength(0);
    });
    it(`${name}: no token redirects to sign-in`, async () => {
      await expect(act(name, { optionKey: 'A', revision: '7', reason: 'x' }, {})).rejects.toMatchObject({ status: 303 });
      expect(writes()).toHaveLength(0);
    });
  }
});

describe('refusal map', () => {
  const table: [string, number][] = [
    ['NODE_WRITE_CONFLICT', 409], ['QUESTION_NOT_DECIDER', 403], ['QUESTION_IMPERSONATION_REFUSED', 403], ['QUESTION_UNKNOWN_OPTION', 409],
    ['QUESTION_NOT_ANSWERED', 409], ['QUESTION_WITHDRAWN', 409], ['QUESTION_INVALID', 400], ['QUESTION_NOT_FOUND', 404],
  ];
  for (const [code, status] of table) {
    it(`${code} maps to fixed text and ${status}, never the server's prose`, async () => {
      mockRequest.mockRejectedValue(gqlError(code));
      const r = await act('answerQuestion', { optionKey: 'A', revision: '7' });
      expect(r.status).toBe(status);
      expect(JSON.stringify(r.data)).not.toContain('server prose');
      expect(r.data?.error).toBe(questionRefusal(code)?.text);
    });
  }
  it('conflict and unknown option ask the client to reload', async () => {
    mockRequest.mockRejectedValue(gqlError('NODE_WRITE_CONFLICT'));
    expect((await act('answerQuestion', { optionKey: 'A', revision: '7' })).data?.reload).toBe(true);
    mockRequest.mockRejectedValue(gqlError('QUESTION_NOT_DECIDER'));
    expect((await act('answerQuestion', { optionKey: 'A', revision: '7' })).data?.reload).toBe(false);
  });
  it('QUESTION_INVALID text does not claim "empty or too long"', () => {
    expect(questionRefusal('QUESTION_INVALID')?.text).toBe('The answer could not be recorded. Reload the question and check it.');
  });
  it('an unknown code gives generic text, not the server message', async () => {
    mockRequest.mockRejectedValue(gqlError('SOMETHING_NEW', 'leaky internal detail'));
    const r = await act('answerQuestion', { optionKey: 'A', revision: '7' });
    expect(r.status).toBe(500);
    expect(JSON.stringify(r.data)).not.toContain('leaky');
  });
});

describe('card query selection', () => {
  const doc = QUESTION_BY_REF_QUERY;
  for (const path of [['question', 'viewerMayAnswer'], ['question', 'revSeq'], ['question', 'answers', 'kind'], ['question', 'options', 'whyNot']]) {
    it(`selects ${path.join('.')}`, () => expect(selectsFieldPath(doc, 'QuestionCard', path)).toBe(true));
  }
  it('is built from the shared fragment', () => expect(doc).toContain(QUESTION_CARD_FIELDS));
});

describe('the question nav read (#3763)', () => {
  const LOGGED = { ...NODE, loc: 'log:q1' };
  const logRow = (code: string, id: string) => ({ id: `q-${code}`, code, title: code, state: 'OPEN', node: { id, memoryId: 'mem-A' } });
  const nodeBatch = { nodeBatch: { nodes: [{ id: 'log-pk', loc: 'log', memoryId: 'mem-A', name: 'Log', nodeType: 'info', tags: [] }] } };
  function serveLogged(question: () => Promise<unknown> | unknown, siblings: () => Promise<unknown> | unknown) {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: LOGGED };
      if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
      if (doc === NODE_ANCESTORS_QUERY) return nodeBatch;
      if (doc === QUESTION_BY_REF_QUERY) return question();
      if (doc === QUESTION_LOG_SIBLINGS_QUERY) return siblings();
      return { memories: { items: [], total: 0 } };
    });
  }
  const siblingCalls = () => mockRequest.mock.calls.filter(([d]) => d === QUESTION_LOG_SIBLINGS_QUERY);
  const ok = () => ({ questions: { total: 2, items: [logRow('Q1', 'leaf-pk'), logRow('Q2', 'n-2')] } });

  it('starts together with the card read: it is asked while the card read is still pending', async () => {
    let release!: (v: unknown) => void;
    const held = new Promise((r) => { release = r; });
    serveLogged(() => held, ok);
    const { load } = await import('./+page.server');
    const loading = load(loadEvent());
    await vi.waitFor(() => expect(questionCalls()).toHaveLength(1));
    await vi.waitFor(() => expect(siblingCalls()).toHaveLength(1));
    release({ question: QUESTION });
    const data = (await loading) as unknown as { questionNav: { total: number } | null };
    expect(data.questionNav).toMatchObject({ total: 2 });
  });

  it('starts before the reads the card waits behind, not only with the card: it is asked while the authored-images read is pending', async () => {
    let release!: (v: unknown) => void;
    const held = new Promise((r) => { release = r; });
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: LOGGED };
      if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
      if (doc === NODE_ANCESTORS_QUERY) return nodeBatch;
      if (doc === QUESTION_LOG_SIBLINGS_QUERY) return ok();
      if (doc === QUESTION_BY_REF_QUERY) return { question: QUESTION };
      if (/query MemoryAuthoredImages\b/.test(doc)) return held;
      return { memories: { items: [], total: 0 } };
    });
    const { load } = await import('./+page.server');
    const loading = load({ ...(loadEvent() as object), parent: vi.fn().mockResolvedValue({ graphNodes: [], graph: { urn: 'hrn:mem:acme.com:mem-a' }, isConsumerMode: false, activeOrgId: 'org-1' }) } as never);
    await vi.waitFor(() => expect(siblingCalls()).toHaveLength(1));
    release({ memory: null });
    await loading;
  });

  it('a node that is not a question, or a question whose log is unknown, asks no sibling read', async () => {
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: { ...LOGGED, role: 'spec' } };
      if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
      if (doc === NODE_ANCESTORS_QUERY) return nodeBatch;
      return { memories: { items: [], total: 0 } };
    });
    const { load } = await import('./+page.server');
    await load(loadEvent());
    expect(siblingCalls()).toHaveLength(0);
    mockRequest.mockReset();
    mockRequest.mockImplementation(async (doc: string) => {
      if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: LOGGED };
      if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
      if (doc === NODE_ANCESTORS_QUERY) return { nodeBatch: { nodes: [] } };
      if (doc === QUESTION_BY_REF_QUERY) return { question: QUESTION };
      return { memories: { items: [], total: 0 } };
    });
    await load(loadEvent());
    expect(siblingCalls()).toHaveLength(0);
  });

  it('a nav read that rejects leaves the page as it is: the card ok, no nav', async () => {
    serveLogged(() => ({ question: QUESTION }), () => { throw new Error('boom'); });
    const { load } = await import('./+page.server');
    const data = (await load(loadEvent())) as unknown as { question: { kind: string }; questionNav: unknown };
    expect(data.question.kind).toBe('ok');
    expect(data.questionNav).toBeNull();
    expect(siblingCalls()).toHaveLength(1);
  });

  it('a nav read that is slow does not change the card: the load answers the card while the read is still held, then adds the nav', async () => {
    let release!: (v: unknown) => void;
    const held = new Promise((r) => { release = r; });
    serveLogged(() => ({ question: QUESTION }), () => held);
    const { load } = await import('./+page.server');
    try {
      const loading = load(loadEvent());
      await vi.waitFor(() => expect(siblingCalls()).toHaveLength(1));
      // The read is asked and still unanswered: the load has not finished, so the card waits for the nav only at the return.
      const early = await Promise.race([Promise.resolve(loading).then(() => 'done'), new Promise((r) => setTimeout(() => r('pending'), 20))]);
      expect(early).toBe('pending');
    } finally {
      release(ok());
    }
    const data = (await load(loadEvent())) as unknown as { question: { kind: string }; questionNav: { total: number } | null };
    expect(data.question.kind).toBe('ok');
    expect(data.questionNav).toMatchObject({ total: 2 });
  });

  it('a load that throws after the nav read has started leaves nothing unhandled, even when the read then rejects', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (e: unknown) => unhandled.push(e);
    process.on('unhandledRejection', onUnhandled);
    try {
      let rejectNav!: (e: unknown) => void;
      const held = new Promise((_, rej) => { rejectNav = rej; });
      mockRequest.mockImplementation(async (doc: string) => {
        if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: LOGGED };
        if (doc === NODE_ANCESTORS_QUERY) return nodeBatch;
        if (doc === QUESTION_LOG_SIBLINGS_QUERY) return held;
        if (doc === QUESTION_BY_REF_QUERY) return { question: QUESTION };
        if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
        return { memories: { items: [], total: 0 } };
      });
      const { load } = await import('./+page.server');
      // The load fails after the nav read has been asked: reading who is looking (locals.user) is what throws, once the read is out.
      const event = { ...(loadEvent() as object), locals: { token: 'tok', get user(): never { if (siblingCalls().length > 0) throw new Error('locals blew up'); return undefined as never; } } } as never;
      const outcome = await Promise.resolve(load(event)).then(() => 'resolved', () => 'rejected');
      expect(outcome).toBe('rejected');
      expect(siblingCalls()).toHaveLength(1);
      rejectNav(new Error('nav boom'));
      await new Promise((r) => setTimeout(r, 30));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
