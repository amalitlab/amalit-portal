/**
 * portal#2237 (Questions P4) — the `createQuestionLog` action. The server decides who may create a log: the portal shows the form to
 * every participant and lets a typed refusal explain. What it checks itself is only that the memory and the deciders are ones it offered.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_MEMORY_SCOPE_QUERY } from '../app-memories';
import { APP_PEOPLE_QUERY, APP_QUESTION_DECIDERS_QUERY, CREATE_QUESTION_LOG_MUTATION, TEAM_ROSTER_QUERY } from '$lib/server/queries';
import { questionLogRefusal } from '$lib/questions/refusal';
import { setupDeciderChoices, setupMemoryChoices } from './setup';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));

const gqlError = (code: string) => ({ response: { errors: [{ message: code, extensions: { code } }] } });
const scopeRow = (id: string, cls: string, kinds: string[] = ['APP_MEMORY']) => ({ memoryId: id, memoryUrn: `hrn:mem:acme.com:${id}`, name: `Memory ${id}`, class: cls, viewerCanWrite: true, sources: kinds.map((kind) => ({ kind, agentId: null })) });
const member = (id: string, name: string) => ({ user: { id, handle: name.toLowerCase(), name } });
let scope: unknown[] = [];
let members: unknown = [];
let createError: unknown = null;
let scopeError: unknown = null;
let appList: unknown = null;

beforeEach(() => {
  request.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  scope = [scopeRow('m1', 'app'), scopeRow('m2', 'knowledge'), scopeRow('m3', 'personal'), scopeRow('m4', 'private'), scopeRow('m5', 'system'), scopeRow('m6', 'group', ['INHERITED_BASE'])];
  members = [member('u1', 'Ada'), member('u2', 'Bob')];
  createError = null;
  appList = null;
  scopeError = null;
  request.mockImplementation(async (q: string) => {
    if (q === APP_MEMORY_SCOPE_QUERY) { if (scopeError) throw scopeError; return { appMemoryScope: { items: scope, total: scope.length } }; }
    if (q === TEAM_ROSTER_QUERY) return { teamRoster: { workers: [] } };
    if (q === APP_PEOPLE_QUERY) return { app: { id: 'app-1', members } };
    if (q === APP_QUESTION_DECIDERS_QUERY) return { appQuestionDeciders: appList, app: { id: 'app-1', viewerManages: true } };
    if (q === CREATE_QUESTION_LOG_MUTATION) { if (createError) throw createError; return { createQuestionLog: { id: 'l1', urn: 'hrn:node:acme.com:m1:questions', name: 'Questions', prefix: 'D' } }; }
    throw new Error(`unexpected query ${q.slice(0, 40)}`);
  });
});

const creates = () => request.mock.calls.filter((c) => c[0] === CREATE_QUESTION_LOG_MUTATION);
async function submit(fields: Record<string, string | string[]>, locals: Record<string, unknown> = {}, search = '') {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  return (actions as any).createQuestionLog({
    request: new Request('http://localhost/app/apps/app-1/questions', { method: 'POST', body }),
    params: { appId: 'app-1' },
    locals: { token: 'tok', user: { id: 'u1', name: 'Ada' }, impersonation: null, ...locals },
    url: new URL(`http://localhost/app/apps/app-1/questions${search}`),
  });
}
const outcome = async (p: Promise<unknown>): Promise<{ returned?: any; thrown?: any }> => p.then((v) => ({ returned: v as any }), (e) => ({ thrown: e as any }));

describe('the App already has its one list of default deciders (portal#3756)', () => {
  beforeEach(() => { appList = { appId: 'app-1', deciderIds: ['u2'], deciders: [{ id: 'u2', handle: 'bob', name: 'Bob', urn: null }] }; });
  it('creates the log without naming deciders, so the server takes the App’s list, and needs none from the form', async () => {
    const r = await outcome(submit({ memoryId: 'm1' }));
    expect(creates()).toHaveLength(1);
    expect(creates()[0][1]).toEqual({ memoryRef: 'm1', loc: 'questions', name: 'Questions' });
    expect(r.thrown).toMatchObject({ status: 303 });
  });
  it('ignores deciders a crafted form names, never sending them', async () => {
    await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(creates()[0][1]).not.toHaveProperty('defaultDeciders');
  });
  it('still checks the memory is one the form offered', async () => {
    const r = await outcome(submit({ memoryId: 'm3' }));
    expect(r.returned).toMatchObject({ status: 400 });
    expect(creates()).toHaveLength(0);
  });
  it('shows the server’s App-wide refusal in plain words', async () => {
    createError = gqlError('QUESTION_DECIDERS_ARE_APP_WIDE');
    const r = await outcome(submit({ memoryId: 'm1' }));
    expect(r.returned).toMatchObject({ status: 409, data: { createLog: { error: expect.stringContaining('whole App') } } });
  });
});

describe('what the action sends', () => {
  it('creates the log at loc "questions", named "Questions", with the chosen deciders and no prefix, then redirects to the tab', async () => {
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1', 'u2'] }));
    expect(creates()).toHaveLength(1);
    expect(creates()[0][1]).toEqual({ memoryRef: 'm1', loc: 'questions', name: 'Questions', defaultDeciders: ['u1', 'u2'] });
    expect(r.thrown).toMatchObject({ status: 303, location: '/app/apps/app-1/questions' });
  });
});

describe('only what was offered is accepted (400, no create request)', () => {
  it.each([
    ['a memory that was not offered', { memoryId: 'm-other', deciders: ['u1'] }],
    ['a personal memory', { memoryId: 'm3', deciders: ['u1'] }],
    ['a private memory', { memoryId: 'm4', deciders: ['u1'] }],
    ['a system memory', { memoryId: 'm5', deciders: ['u1'] }],
    ['a memory the App only inherits from its base Agent', { memoryId: 'm6', deciders: ['u1'] }],
    ['no memory', { deciders: ['u1'] }],
    ['a decider that was not offered', { memoryId: 'm1', deciders: ['u1', 'u-stranger'] }],
    ['no decider at all', { memoryId: 'm1' }],
    ['the same decider twice', { memoryId: 'm1', deciders: ['u1', 'u1'] }],
  ])('refuses %s', async (_what, fields) => {
    const r = await outcome(submit(fields as Record<string, string | string[]>));
    expect(creates()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 400 });
  });

  it('refuses more than twenty deciders', async () => {
    members = Array.from({ length: 25 }, (_, i) => member(`p${i}`, `P${i}`));
    const r = await outcome(submit({ memoryId: 'm1', deciders: Array.from({ length: 21 }, (_, i) => `p${i}`) }));
    expect(creates()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 400 });
  });

  it('withheld members: only the viewer may be a decider', async () => {
    members = null;
    expect((await outcome(submit({ memoryId: 'm1', deciders: ['u2'] }))).returned).toMatchObject({ status: 400 });
    expect(creates()).toHaveLength(0);
    await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(creates()[0][1]).toMatchObject({ defaultDeciders: ['u1'] });
  });
});

describe('portal#2664 follow-ups', () => {
  it('QUESTION_LOG_EXISTS with only one memory on offer does not say "choose another": there is none', async () => {
    scope = [scopeRow('m1', 'app')];
    createError = gqlError('QUESTION_LOG_EXISTS');
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(r.returned).toMatchObject({ status: 409 });
    expect(r.returned.data.createLog.error).not.toMatch(/Choose another memory/);
    expect(r.returned.data.createLog.error).toMatch(/offers no other memory/i);
  });
  it('QUESTION_LOG_EXISTS with several memories on offer still says to choose another', async () => {
    createError = gqlError('QUESTION_LOG_EXISTS');
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(r.returned.data.createLog.error).toMatch(/Choose another memory/);
  });
  it('a readable but empty memory scope still answers 400 (nothing was offered), not 503', async () => {
    scope = [];
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(creates()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 400 });
  });
});

describe('BLIND findings', () => {
  it('an unreadable memory scope is a load failure, not "choose a memory" (F1)', async () => {
    scopeError = new Error('boom');
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(creates()).toHaveLength(0);
    expect(r.returned).toMatchObject({ status: 503 });
    expect(r.returned.data.createLog.error).toMatch(/Couldn.t load the App.s memories/);
    expect(r.returned.data.createLog.values).toEqual({ memoryId: 'm1', deciders: ['u1'] });
  });
  it('an unknown error keeps the submitted choices too (F5)', async () => {
    createError = new Error('network');
    const r = await outcome(submit({ memoryId: 'm2', deciders: ['u2'] }));
    expect(r.returned).toMatchObject({ status: 500 });
    expect(r.returned.data.createLog.values).toEqual({ memoryId: 'm2', deciders: ['u2'] });
  });
});

describe('the guards come first', () => {
  it('a missing token redirects to sign-in and reads nothing', async () => {
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }, { token: null }));
    expect(r.thrown).toMatchObject({ status: 303 });
    expect(request).not.toHaveBeenCalled();
  });
  it('under impersonation: 403 and no request of any kind', async () => {
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }, { impersonation: { by: 'staff' } }));
    expect(r.returned).toMatchObject({ status: 403 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('the App’s list cannot be read when the form is sent (#3775)', () => {
  it('is a could-not-load refusal, not "choose a person", and sends no create', async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_QUESTION_DECIDERS_QUERY) throw new Error('boom'); return base(q, v); });
    const r = await submit({ memoryId: 'm1' });
    expect(r).toMatchObject({ status: 503, data: { createLog: { error: 'Couldn’t load the App’s default deciders. Reload to try again.', values: { memoryId: 'm1' } } } });
    expect(JSON.stringify(r)).not.toContain('at least one person');
    expect(creates()).toHaveLength(0);
  });
  it('but a form that named deciders goes on with them: only the missing deciders field is a could-not-load', async () => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_QUESTION_DECIDERS_QUERY) throw new Error('boom'); return base(q, v); });
    await expect(submit({ memoryId: 'm1', deciders: ['u1'] })).rejects.toMatchObject({ status: 303 });
    expect(creates()).toHaveLength(1);
    expect(creates()[0][1]).toMatchObject({ defaultDeciders: ['u1'] });
  });
});

describe('typed refusals (known codes only)', () => {
  it.each([
    ['QUESTION_FORBIDDEN', 403, 'Only a manager of that memory or an owner of this App can set up questions, and only whoever manages this App can name its first deciders.'],
    ['QUESTION_DECIDER_NOT_ELIGIBLE', 400, 'One of the people you chose cannot write that memory, so they cannot decide there. Give them write access first, or leave them out.'],
    ['QUESTION_LOG_EXISTS', 409, "That memory already has, or once had, a node at 'questions'. Choose another memory."],
    ['QUESTION_LOG_ENCRYPTED', 400, 'An encrypted memory cannot hold a question log.'],
    ['QUESTION_LOG_MIRRORED', 400, 'A memory mirrored from Git cannot hold a question log.'],
    ['QUESTION_LOG_SYSTEM_MEMORY', 400, 'That memory cannot hold a question log. Choose one of the App’s own memories.'],
    ['QUESTION_LOG_ANONYMOUS_MEMORY', 400, 'That memory cannot hold a question log. Choose one of the App’s own memories.'],
  ])('%s maps to %i and its own text', async (code, status, text) => {
    expect(questionLogRefusal(code)).toEqual({ status, text });
    createError = gqlError(code);
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(r.returned).toMatchObject({ status, data: { createLog: { error: text } } });
  });
  it('a refusal hands the submitted memory and deciders back, so the form is not reset (UX P2)', async () => {
    createError = gqlError('QUESTION_DECIDER_NOT_ELIGIBLE');
    const r = await outcome(submit({ memoryId: 'm2', deciders: ['u1', 'u2'] }));
    expect(r.returned.data.createLog.values).toEqual({ memoryId: 'm2', deciders: ['u1', 'u2'] });
  });
  it('an invalid submission hands back what was sent too', async () => {
    const r = await outcome(submit({ memoryId: 'm2', deciders: ['u-stranger'] }));
    expect(r.returned.data.createLog.values).toEqual({ memoryId: 'm2', deciders: ['u-stranger'] });
  });
  it('an unknown code is not mapped, and takes the generic text with status 500', async () => {
    expect(questionLogRefusal('SOMETHING_NEW')).toBeNull();
    createError = gqlError('SOMETHING_NEW');
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }));
    expect(r.returned).toMatchObject({ status: 500 });
    expect(r.returned.data.createLog.error).not.toContain('SOMETHING_NEW');
  });
});

describe('the choices the form offers', () => {
  it('memories: the App’s own, group and knowledge ones; not personal, private, system or inherited-only', () => {
    expect(setupMemoryChoices(scope as never)!.map((m) => m.id)).toEqual(['m1', 'm2']);
  });
  it('an unavailable scope is null, not an empty list', () => expect(setupMemoryChoices(null)).toBeNull());
  it('deciders: the people, with the viewer first; withheld or failed members leave the viewer alone and fixed', () => {
    const viewer = { id: 'u1', name: 'Ada' };
    expect(setupDeciderChoices({ people: [{ id: 'u2', name: 'Bob', handle: 'bob' }, { id: 'u1', name: 'Ada', handle: 'ada' }], withheld: false, failed: false }, viewer))
      .toMatchObject({ fixed: false, people: [{ id: 'u1' }, { id: 'u2' }] });
    expect(setupDeciderChoices({ people: [], withheld: true, failed: false }, viewer)).toMatchObject({ fixed: true, reason: 'withheld', people: [{ id: 'u1', name: 'Ada' }] });
    expect(setupDeciderChoices({ people: [], withheld: false, failed: true }, viewer)).toMatchObject({ fixed: true, reason: 'failed', people: [{ id: 'u1' }] });
  });
});

/** portal#3334: the view's own query survives the submit, in the loader's canonical form, and the path never comes from the query. */
describe('the Questions view survives a successful submit', () => {
  const ok = { memoryId: 'm1', deciders: ['u1'] };
  const location = async (search: string) => (await outcome(submit(ok, {}, search))).thrown?.location;

  it('redirects to the canonical form of the view parameters; duplicates keep the first, unknown keys are dropped', async () => {
    expect(await location('?status=all&assignee=all&sort=newest&priority=urgent,low&search=%20abc%20&offset=50&status=pending&x=1&/createQuestionLog'))
      .toBe('/app/apps/app-1/questions?status=all&assignee=all&sort=newest&priority=low%2Curgent&search=abc&offset=50');
  });
  it('drops a malformed value', async () => {
    expect(await location('?status=bogus&sort=oldest')).toBe('/app/apps/app-1/questions?sort=oldest');
  });
  it('is the bare path with no view query', async () => {
    expect(await location('')).toBe('/app/apps/app-1/questions');
    expect(await location('?/createQuestionLog')).toBe('/app/apps/app-1/questions');
  });
  it('cannot be steered off the App’s Questions path by a view parameter', async () => {
    for (const evil of ['//evil.example/x', 'https://evil.example', '/app/apps/other/questions', '../../x']) {
      const to = await location(`?search=${encodeURIComponent(evil)}&assignee=${encodeURIComponent(evil)}&status=${encodeURIComponent(evil)}`);
      // A valid search term is kept (percent-encoded, inside the query); the path is the route's own and nothing else.
      expect(to.split('?')[0]).toBe('/app/apps/app-1/questions');
      expect(new URL(to, 'http://localhost').origin).toBe('http://localhost');
    }
  });
});

describe('a refusal is unchanged by the view query', () => {
  it('keeps its status, text and submitted choices', async () => {
    createError = gqlError('QUESTION_LOG_EXISTS');
    const r = await outcome(submit({ memoryId: 'm1', deciders: ['u1'] }, {}, '?status=all&search=abc'));
    expect(r.returned.status).toBe(questionLogRefusal('QUESTION_LOG_EXISTS')!.status);
    expect(r.returned.data.createLog.values).toEqual({ memoryId: 'm1', deciders: ['u1'] });
  });
});

describe('#3793 items 7 and 8: a failed read, in each shape it can take', () => {
  const FAILS: [string, unknown][] = [
    ['a network error', new Error('boom')],
    ['a GraphQL error with a typed code', gqlError('FORBIDDEN')],
    ['an App the server does not know', gqlError('APP_NOT_FOUND')],
    ['a rejection that is not an Error', 'down'],
    ['a rejection with nothing in it', undefined],
  ];
  const failing = (e: unknown) => {
    const base = request.getMockImplementation()!;
    request.mockImplementation(async (q: string, v: unknown) => { if (q === APP_QUESTION_DECIDERS_QUERY) throw e; return base(q, v); });
  };
  it.each(FAILS)('the read after %s is `failed`, never an empty list', async (_n, e) => {
    const { readAppQuestionDeciders } = await import('$lib/server/app-question-deciders');
    expect(await readAppQuestionDeciders({ request: async () => { throw e; } } as never, 'app-1')).toEqual({ kind: 'failed' });
  });
  it.each(FAILS)('a form with no deciders is a could-not-load after %s, and sends no create', async (_n, e) => {
    failing(e);
    const r = await submit({ memoryId: 'm1' });
    expect(r).toMatchObject({ status: 503, data: { createLog: { error: 'Couldn’t load the App’s default deciders. Reload to try again.' } } });
    expect(creates()).toHaveLength(0);
  });
  it('a form that went out while the page could not read the list, and the list now reads as none: says reload, and sends no create', async () => {
    const r = await submit({ memoryId: 'm1', decidersUnread: '1' });
    expect(r).toMatchObject({ status: 409, data: { createLog: { error: 'The page couldn’t load the App’s default deciders when it opened. Reload the page, then choose who decides.', values: { memoryId: 'm1' } } } });
    expect(creates()).toHaveLength(0);
  });
  it('the same form with deciders named goes on with them', async () => {
    await expect(submit({ memoryId: 'm1', decidersUnread: '1', deciders: ['u1'] })).rejects.toMatchObject({ status: 303 });
    expect(creates()[0][1]).toMatchObject({ defaultDeciders: ['u1'] });
  });
  it('a form that never held the marker, with no one chosen, is still "choose at least one person"', async () => {
    const r = await submit({ memoryId: 'm1' });
    expect(r).toMatchObject({ status: 400, data: { createLog: { error: 'Choose a memory and at least one person who decides.' } } });
  });
  it('QUESTION_NO_DECIDERS after a failed read and no list: the form named deciders, the server still refuses, and the person is told in words', async () => {
    failing(new Error('boom'));
    createError = gqlError('QUESTION_NO_DECIDERS');
    const r = await submit({ memoryId: 'm1', deciders: ['u1'] });
    expect(creates()).toHaveLength(1);
    expect(r).toMatchObject({ status: 409, data: { createLog: { error: 'No one is chosen to decide this App’s questions. Choose at least one person, or ask a manager of the App to choose who decides.', values: { memoryId: 'm1', deciders: ['u1'] } } } });
  });
});
