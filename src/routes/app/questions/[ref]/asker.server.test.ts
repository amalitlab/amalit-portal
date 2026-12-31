/**
 * portal#3765 (amalit-server#9712): the asker's own page for a private question, at /app/questions/[ref].
 * Gate conditions (Xabat): 1 the node text is never read for the asker; 2 no answer action, amend and withdraw only; 3 a stranger's
 * not-found reads as any other missing question; 4 nothing private reaches a shared cache, a log line or an error report.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const warn = vi.spyOn(console, 'warn');
const error = vi.spyOn(console, 'error');
const log = vi.spyOn(console, 'log');
beforeEach(() => {
  request.mockReset();
  for (const s of [warn, error, log]) s.mockReset().mockImplementation(() => {});
});

const SECRET = 'Should I tell Dana about the layoff list?';
const card = (over: Record<string, unknown> = {}) => ({
  id: 'q1', urn: 'hrn:node:acme.com:m:q1', portalUrl: null, code: 'Q7', title: SECRET, background: 'Private background text',
  private: true, state: 'OPEN', answered: false, revSeq: 2, viewerIsDecider: false, viewerMayAnswer: false, options: [], answers: [],
  blocks: [], sources: [], specsTouched: [], specsMustChange: [], deciders: [], askedBy: null, ...over,
});
const ev = (over: Record<string, unknown> = {}) => {
  const setHeaders = vi.fn();
  return { params: { ref: 'Q7' }, locals: { token: 't', user: { id: 'u1' } }, url: new URL('http://localhost/app/questions/Q7'), setHeaders, ...over } as Record<string, unknown> & { setHeaders: ReturnType<typeof vi.fn> };
};
/** The loader as the tests call it: a bare event in, its data (or its throw) out. */
const run = async (load: unknown, e: unknown): Promise<any> => (load as (e: unknown) => Promise<unknown>)(e);
const form = (fields: Record<string, string>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  return new Request('http://localhost/app/questions/Q7', { method: 'POST', body });
};

describe('the asker’s page: load', () => {
  it('reads the question by its ref and never selects the node (condition 1)', async () => {
    request.mockResolvedValue({ question: card() });
    const { load } = await import('./+page.server');
    const e = ev();
    const data = (await run(load, e)) as { question: { title: string; private: boolean } };
    expect(request).toHaveBeenCalledTimes(1);
    const [doc, vars] = request.mock.calls[0];
    expect(String(doc)).toMatch(/question\(ref: \$ref\)/);
    expect(String(doc)).not.toMatch(/\bnode\b\s*\{/);
    expect(String(doc)).toMatch(/\bprivate\b/);
    expect(vars).toEqual({ ref: 'Q7' });
    expect(data.question).toMatchObject({ title: SECRET, private: true });
  });

  it('is never kept by a shared cache: private, no-store, and no module-level copy (condition 4)', async () => {
    request.mockResolvedValue({ question: card() });
    const { load } = await import('./+page.server');
    const e = ev();
    await run(load, e);
    expect(e.setHeaders).toHaveBeenCalledWith(expect.objectContaining({ 'cache-control': expect.stringMatching(/private/) }));
    expect(e.setHeaders.mock.calls[0][0]['cache-control']).toMatch(/no-store/);
    // a second person asking for the same ref gets what the server says to them, not what the first was shown
    request.mockResolvedValue({ question: null });
    await expect(run(load, ev({ locals: { token: 'other', user: { id: 'u2' } } }))).rejects.toMatchObject({ status: 404 });
  });

  it('writes the question text to no log and no error report, on success or on failure (condition 4)', async () => {
    const { load } = await import('./+page.server');
    request.mockResolvedValue({ question: card() });
    await run(load, ev());
    request.mockRejectedValue(Object.assign(new Error(`failed on ${SECRET}`), { response: { errors: [{ message: SECRET }] } }));
    const out = (await run(load, ev())) as { failed?: boolean };
    expect(out.failed).toBe(true);
    for (const s of [warn, error, log]) expect(JSON.stringify(s.mock.calls)).not.toContain('layoff');
  });

  it('answers a stranger’s null as any other missing question: 404 with the page’s one missing text (condition 3)', async () => {
    const { load } = await import('./+page.server');
    request.mockResolvedValue({ question: null });
    const a = await run(load, ev()).catch((x: unknown) => x);
    request.mockResolvedValue({ question: null });
    const b = await run(load, ev({ params: { ref: 'hrn:node:acme.com:m:nothing' } })).catch((x: unknown) => x);
    expect(a).toMatchObject({ status: 404 });
    expect(JSON.stringify(a)).toBe(JSON.stringify({ ...(b as object) }));
    expect(JSON.stringify(a)).not.toMatch(/private/i);
  });

  it('a server answer of QUESTION_NOT_FOUND is the same 404 as a null, not a loading failure (BLIND P2)', async () => {
    const { load } = await import('./+page.server');
    request.mockResolvedValue({ question: null });
    const viaNull = await run(load, ev()).catch((x: unknown) => x);
    request.mockRejectedValue(Object.assign(new Error('x'), { response: { errors: [{ message: 'm', extensions: { code: 'QUESTION_NOT_FOUND' } }] } }));
    const viaCode = await run(load, ev()).catch((x: unknown) => x);
    expect(viaCode).toMatchObject({ status: 404 });
    expect(JSON.stringify({ ...(viaCode as object) })).toBe(JSON.stringify({ ...(viaNull as object) }));
  });

  it('a failed read is a failure, not a missing question', async () => {
    request.mockRejectedValue(new Error('boom'));
    const { load } = await import('./+page.server');
    expect(await run(load, ev())).toMatchObject({ failed: true, question: null });
  });

  it('sends a visitor with no session to sign in', async () => {
    const { load } = await import('./+page.server');
    await expect(run(load, ev({ locals: {} }))).rejects.toMatchObject({ status: 303 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the asker’s page: actions (condition 2)', () => {
  it('offers no answer action at all: the asker never answers', async () => {
    const { actions } = await import('./+page.server');
    expect(Object.keys(actions).sort()).toEqual(['amendQuestion', 'withdrawQuestion']);
  });

  it('withdraws with a reason and the revision it was read at, naming the question in the form', async () => {
    request.mockResolvedValue({ withdrawQuestion: { id: 'q1' } });
    const { actions } = await import('./+page.server');
    const out = await actions.withdrawQuestion({ request: form({ ref: 'q1', revision: '2', reason: 'Settled in person' }), params: { ref: 'Q7' }, locals: { token: 't' }, url: new URL('http://localhost/app/questions/Q7') } as never);
    expect(request.mock.calls[0][1]).toMatchObject({ ref: 'q1', reason: 'Settled in person', expectedRevision: 2 });
    expect(out).toMatchObject({ ok: true });
  });

  it('amends the title and the details with a reason, and sends nothing else', async () => {
    request.mockResolvedValue({ amendQuestion: { id: 'q1' } });
    const { actions } = await import('./+page.server');
    const out = await actions.amendQuestion({ request: form({ ref: 'q1', revision: '2', title: 'Should I tell Dana?', background: 'Shorter', reason: 'Less specific' }), params: { ref: 'Q7' }, locals: { token: 't' }, url: new URL('http://localhost/app/questions/Q7') } as never);
    expect(String(request.mock.calls[0][0])).toMatch(/amendQuestion\(/);
    expect(request.mock.calls[0][1]).toEqual({ ref: 'q1', expectedRevision: 2, reason: 'Less specific', input: { title: 'Should I tell Dana?', background: 'Shorter' } });
    expect(out).toMatchObject({ ok: true });
  });

  it('refuses an amend that changes nothing, before any request', async () => {
    const { actions } = await import('./+page.server');
    const out = await actions.amendQuestion({ request: form({ ref: 'q1', revision: '2', reason: 'why' }), params: { ref: 'Q7' }, locals: { token: 't' }, url: new URL('http://localhost/app/questions/Q7') } as never);
    expect(out).toMatchObject({ status: 400 });
    expect(request).not.toHaveBeenCalled();
  });

  it('shows the server’s refusal after the first answer in plain words, and a reload', async () => {
    const e = Object.assign(new Error('x'), { response: { errors: [{ message: 'm', extensions: { code: 'QUESTION_NOT_DECIDER' } }] } });
    request.mockRejectedValue(e);
    const { actions } = await import('./+page.server');
    const out = await actions.withdrawQuestion({ request: form({ ref: 'q1', revision: '2', reason: 'r' }), params: { ref: 'Q7' }, locals: { token: 't' }, url: new URL('http://localhost/app/questions/Q7') } as never);
    expect(out).toMatchObject({ status: 403 });
    expect((out as { data: { error: string } }).data.error).toMatch(/^Only one of this question’s deciders|^Only one of this question's deciders/);
    // The code rides along for the page's logic; what the person reads is the words.
    expect((out as { data: { error: string } }).data.error).not.toMatch(/QUESTION_/);
  });
});
