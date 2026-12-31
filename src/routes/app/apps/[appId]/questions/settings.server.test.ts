/**
 * portal#3756 (amalit-server#9655) — the App's one list of default deciders, and renaming a log. The server judges who may: a manager
 * of the App changes the list and renames, and a refusal is shown, never pre-empted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_QUESTION_DECIDERS_QUERY, RENAME_QUESTION_LOG_MUTATION, SET_APP_QUESTION_DECIDERS_MUTATION } from '$lib/server/queries';
import { readAppQuestionDeciders } from '$lib/server/app-question-deciders';
import { questionLogRefusal, questionSettingsRefusal } from '$lib/questions/refusal';

const request = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request }) }));
const gqlError = (code: string) => ({ response: { errors: [{ message: code, extensions: { code } }] } });
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

const person = (id: string, name: string) => ({ id, handle: name.toLowerCase(), name, urn: `hrn:user:acme.com:${name.toLowerCase()}` });

describe('readAppQuestionDeciders', () => {
  it('reads the list and whether the viewer manages the App', async () => {
    request.mockResolvedValue({ appQuestionDeciders: { appId: 'a1', deciderIds: ['u1'], deciders: [person('u1', 'Ada')] }, app: { id: 'a1', viewerManages: true } });
    const r = await readAppQuestionDeciders({ request } as never, 'a1');
    expect(request).toHaveBeenCalledWith(APP_QUESTION_DECIDERS_QUERY, { appRef: 'a1', ref: 'a1' });
    expect(r).toEqual({ kind: 'ok', deciders: [person('u1', 'Ada')], viewerManages: true });
  });
  it('a person the server sends without a URN has none: the portal composes no hrn:user:<handle> (#3775)', async () => {
    request.mockResolvedValue({ appQuestionDeciders: { appId: 'a1', deciderIds: ['u1', 'u2'], deciders: [{ id: 'u1', handle: 'ada', name: 'Ada', urn: null }, { id: 'u2', handle: null, name: 'Bob', urn: 'hrn:user:acme.com:bob' }] }, app: { id: 'a1', viewerManages: true } });
    const r = await readAppQuestionDeciders({ request } as never, 'a1');
    expect(r.kind === 'ok' && r.deciders?.map((d) => d.urn)).toEqual([null, 'hrn:user:acme.com:bob']);
  });
  it('a person URN the server sends is passed through exactly as sent, even when it is not what the handle would compose (#3785)', async () => {
    request.mockResolvedValue({ appQuestionDeciders: { appId: 'a1', deciderIds: ['u1'], deciders: [{ id: 'u1', handle: 'ada', name: 'Ada', urn: 'hrn:user:acme.com:ada-lovelace' }] }, app: { id: 'a1', viewerManages: true } });
    const r = await readAppQuestionDeciders({ request } as never, 'a1');
    expect(r.kind === 'ok' && r.deciders?.[0].urn).toBe('hrn:user:acme.com:ada-lovelace');
  });
  it('null means the managers have not chosen a list yet, which is not an empty list', async () => {
    request.mockResolvedValue({ appQuestionDeciders: null, app: { id: 'a1', viewerManages: false } });
    expect(await readAppQuestionDeciders({ request } as never, 'a1')).toEqual({ kind: 'ok', deciders: null, viewerManages: false });
  });
  it('a failed read is a failure, never an empty list', async () => {
    request.mockRejectedValue(new Error('boom'));
    expect(await readAppQuestionDeciders({ request } as never, 'a1')).toEqual({ kind: 'failed' });
  });
});

async function act(name: 'setAppDeciders' | 'renameLog', fields: Record<string, string | string[]>, locals: Record<string, unknown> = {}) {
  const { actions } = await import('./+page.server');
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  return (actions as any)[name]({
    request: new Request('http://localhost/app/apps/app-1/questions', { method: 'POST', body }),
    params: { appId: 'app-1' },
    locals: { token: 'tok', user: { id: 'u1', name: 'Ada' }, impersonation: null, ...locals },
    url: new URL('http://localhost/app/apps/app-1/questions'),
  });
}
const outcome = (p: Promise<unknown>): Promise<{ returned?: any; thrown?: any }> => p.then((v) => ({ returned: v as any }), (e) => ({ thrown: e as any }));
const sent = (q: string) => request.mock.calls.filter((c) => c[0] === q);

describe('setAppDeciders', () => {
  it('replaces the list with the chosen people and the reason, for the App in the route', async () => {
    request.mockResolvedValue({ setAppQuestionDeciders: { appId: 'app-1', deciderIds: ['u1', 'u2'] } });
    const r = await act('setAppDeciders', { deciders: ['u1', 'u2'], reason: 'Ada is away' });
    expect(sent(SET_APP_QUESTION_DECIDERS_MUTATION)[0][1]).toEqual({ appRef: 'app-1', deciders: ['u1', 'u2'], reason: 'Ada is away' });
    expect(r).toMatchObject({ appDeciders: { ok: true } });
  });
  it('names at least one and at most twenty people, and a reason, before asking the server', async () => {
    for (const fields of [{ deciders: [], reason: 'x' }, { deciders: Array.from({ length: 21 }, (_, i) => `u${i}`), reason: 'x' }, { deciders: ['u1'], reason: '  ' }]) {
      const r = await act('setAppDeciders', fields);
      expect(r).toMatchObject({ status: 400, data: { appDeciders: { error: expect.any(String) } } });
    }
    expect(request).not.toHaveBeenCalled();
  });
  it('shows the server’s refusal for a caller who does not manage the App, in plain words', async () => {
    request.mockRejectedValue(gqlError('QUESTION_FORBIDDEN'));
    const r = await act('setAppDeciders', { deciders: ['u1'], reason: 'x' });
    expect(r).toMatchObject({ status: 403, data: { appDeciders: { error: 'Only whoever manages this App, signed in as themselves, can change who decides.', values: { deciders: ['u1'], reason: 'x' } } } });
  });
  it('is refused while impersonating, without a request', async () => {
    const r = await act('setAppDeciders', { deciders: ['u1'], reason: 'x' }, { impersonation: { id: 'u2' } });
    expect(r).toMatchObject({ status: 403 });
    expect(request).not.toHaveBeenCalled();
  });
  it('sends a visitor with no session to sign in', async () => {
    expect((await outcome(act('setAppDeciders', { deciders: ['u1'], reason: 'x' }, { token: null }))).thrown).toMatchObject({ status: 303 });
  });
});

describe('renameLog', () => {
  const form = { logRef: 'l1', name: 'Questions', reason: 'Plain name', revision: '4' };
  it('renames at the revision shown, with the reason', async () => {
    request.mockResolvedValue({ renameQuestionLog: { id: 'l1', name: 'Questions' } });
    const r = await act('renameLog', form);
    expect(sent(RENAME_QUESTION_LOG_MUTATION)[0][1]).toEqual({ logRef: 'l1', name: 'Questions', reason: 'Plain name', expectedRevision: 4 });
    expect(r).toMatchObject({ renameLog: { ok: true, logRef: 'l1' } });
  });
  it('a changed revision says to save again, flags the conflict, and keeps what was typed (#3775)', async () => {
    request.mockRejectedValue(gqlError('NODE_WRITE_CONFLICT'));
    const r = await act('renameLog', form);
    expect(r).toMatchObject({ status: 409, data: { renameLog: { logRef: 'l1', conflict: true, error: 'Someone else changed it. Save again to replace it.', values: { name: 'Questions', reason: 'Plain name' } } } });
    expect(JSON.stringify(r)).not.toContain('Reload and try again');
  });
  it('another refusal is not a conflict, and a person who may not rename is told who may (#3775)', async () => {
    request.mockRejectedValue(gqlError('QUESTION_FORBIDDEN'));
    const r = await act('renameLog', form);
    expect(r).toMatchObject({ status: 403, data: { renameLog: { conflict: false, error: 'Only a manager of the log’s memory or an owner of this App can rename its question log.' } } });
    expect(JSON.stringify(r)).not.toContain('who decides');
  });
  it('asks for a one-line name of at most 300 characters, a reason and a revision before asking the server', async () => {
    for (const f of [{ ...form, name: '  ' }, { ...form, name: 'a\nb' }, { ...form, name: 'x'.repeat(301) }, { ...form, reason: '' }, { ...form, revision: 'abc' }]) {
      expect(await act('renameLog', f)).toMatchObject({ status: 400, data: { renameLog: { logRef: 'l1' } } });
    }
    expect(request).not.toHaveBeenCalled();
  });
  it('is refused while impersonating, without a request', async () => {
    expect(await act('renameLog', form, { impersonation: { id: 'u2' } })).toMatchObject({ status: 403 });
    expect(request).not.toHaveBeenCalled();
  });
});

describe('refusals', () => {
  it('maps the settings codes in plain words and nothing else', () => {
    expect(questionSettingsRefusal('QUESTION_DECIDER_NOT_ELIGIBLE')?.status).toBe(400);
    expect(questionSettingsRefusal('NODE_WRITE_CONFLICT')?.text).toBe('Someone changed it. Reload and try again.');
    expect(questionSettingsRefusal('SOMETHING_ELSE')).toBeNull();
  });
  it('createQuestionLog can be told the deciders are App-wide', () => {
    expect(questionLogRefusal('QUESTION_DECIDERS_ARE_APP_WIDE')?.text).toContain('whole App');
  });
});
