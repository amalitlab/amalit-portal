/**
 * portal#3037 (hadron-server#6103) and portal#3511: the save action reads the stored object, merges the person's edits over it and sends
 * `updateAgent/updateApp(ref, chatTurnLimits)` and nothing else; the object replaces the setting and null clears it. A malformed value is
 * refused against its field before any request, the server's BAD_USER_INPUT `extensions.field` lands on that field, and the maxima are read at
 * run time (null when the server does not expose them).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadChatTurnLimitMaximums, saveChatTurnLimits } from './chat-turn-limits';
import { wasField } from '$lib/chat-turn-limits';
import {
  APP_CHAT_TURN_LIMITS_READ_QUERY, AGENT_CHAT_TURN_LIMITS_READ_QUERY, UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION, UPDATE_APP_CHAT_TURN_LIMITS_MUTATION,
} from './queries';
import serverErrors from '../test/fixtures/hadron-server-chat-limit-errors.json';

const request = vi.fn();
const client = { request } as never;
/** What the read answers; the mutation answers `{}` unless a test makes it fail. */
let stored: unknown = null;
let manages = true;
let writeError: unknown = null;
beforeEach(() => {
  stored = null; manages = true; writeError = null;
  request.mockReset();
  request.mockImplementation(async (query: string) => {
    if (query === AGENT_CHAT_TURN_LIMITS_READ_QUERY) return { agent: { id: 'x-1', chatTurnLimits: stored } };
    if (query === APP_CHAT_TURN_LIMITS_READ_QUERY) return { app: { id: 'x-1', chatTurnLimits: stored, viewerManages: manages } };
    if (writeError) throw writeError;
    return {};
  });
});
const writes = () => request.mock.calls.filter(([q]) => q === UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION || q === UPDATE_APP_CHAT_TURN_LIMITS_MUTATION);
const fd = (o: Record<string, string>) => async () => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const gqlError = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ response: { errors: [{ message, extensions: { code, ...extra } }] } });
const save = (o: Record<string, string>, subject: 'agent' | 'app' = 'agent') =>
  saveChatTurnLimits({ client, mutation: subject === 'agent' ? UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION : UPDATE_APP_CHAT_TURN_LIMITS_MUTATION, ref: 'x-1', subject, formData: fd(o), url: new URL('http://localhost/app/agents/x-1?tab=settings&/updateChatTurnLimits') }) as Promise<{ status?: number; data?: Record<string, unknown> }>;

describe('save chat turn limits (portal#3037)', () => {
  it('sends exactly ref and the filled fields, on the Agent and on the App', async () => {
    expect(await save({ inputChars: '500', requestMs: '' })).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 500 } });
    expect(request).toHaveBeenCalledWith(UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { inputChars: 500 } });
    await save({ outputTokens: '64' }, 'app');
    expect(request).toHaveBeenLastCalledWith(UPDATE_APP_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { outputTokens: 64 } });
    expect(writes()).toHaveLength(2);
  });
  it('clears with null when every field is empty (never an omitted variable, which would leave it)', async () => {
    stored = { inputChars: 5 };
    await save({ inputChars: '' });
    expect(request).toHaveBeenCalledWith(expect.any(String), { ref: 'x-1', chatTurnLimits: null });
  });
  it('refuses a malformed value against its field and sends nothing', async () => {
    const r = await save({ inputChars: '0', requestMs: '5.5' });
    expect(r.status).toBe(400);
    expect(Object.keys((r.data as { chatTurnLimitsFields: object }).chatTurnLimitsFields).sort()).toEqual(['inputChars', 'requestMs']);
    expect(request).not.toHaveBeenCalled();
  });
  it('a body that cannot be parsed is a 400, not a route error', async () => {
    const r = (await saveChatTurnLimits({ client, mutation: 'm', ref: 'x', subject: 'agent', formData: async () => { throw new TypeError('bad body'); }, url: new URL('http://localhost/app') })) as { status: number };
    expect(r.status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
  it('puts the server refusal on the field it names', async () => {
    writeError = { response: { errors: [serverErrors.errors.aboveMaximum] } };
    const r = await save({ requestMs: '999999999' });
    expect(r.status).toBe(400);
    expect(Object.keys((r.data as { chatTurnLimitsFields: object }).chatTurnLimitsFields)).toEqual(['requestMs']);
  });
  it('shows a refusal that names no field as a form error', async () => {
    writeError = { response: { errors: [serverErrors.errors.notAnObject] } };
    const r = await save({ inputChars: '5' });
    expect(r.status).toBe(400);
    expect(r.data?.chatTurnLimitsError).toBeTruthy();
  });
  it.each([['agent', 'AGENT_NOT_FOUND'], ['app', 'APP_NOT_FOUND']] as const)('maps FORBIDDEN to 403 and %s not-found to 404', async (subject, code) => {
    writeError = gqlError('FORBIDDEN', 'no');
    expect((await save({ inputChars: '5' }, subject)).status).toBe(403);
    writeError = gqlError(code, 'gone');
    expect((await save({ inputChars: '5' }, subject)).status).toBe(404);
  });
  it('an unrecognised failure may have committed: 502, uncertain, never "Not saved"', async () => {
    writeError = new Error('socket hang up');
    const r = await save({ inputChars: '5' });
    expect(r.status).toBe(502);
    expect(r.data?.uncertain).toBe(true);
  });
});

describe('a save merges over the stored object (portal#3511)', () => {
  const was = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`was.${k}`, v]));
  it('reads the stored object first and sends back every key the person did not edit, known or not', async () => {
    stored = { inputChars: 500, criterionChars: 100, judgedReplyChars: 200, someNewLimit: 7 };
    await save({ inputChars: '600', ...was({ inputChars: '500' }) });
    expect(request.mock.calls[0]![0]).toBe(AGENT_CHAT_TURN_LIMITS_READ_QUERY);
    expect(writes()).toEqual([[UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { inputChars: 600, criterionChars: 100, judgedReplyChars: 200, someNewLimit: 7 } }]]);
  });
  it('does the same on an App', async () => {
    stored = { requestMs: 9000, criterionChars: 100 };
    await save({ requestMs: '', ...was({ requestMs: '9000' }) }, 'app');
    expect(writes()).toEqual([[UPDATE_APP_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { criterionChars: 100 } }]]);
  });
  it('a field another client changed since the page loaded stays as stored when this person did not edit it', async () => {
    stored = { inputChars: 500, requestMs: 9000 };
    await save({ inputChars: '600', requestMs: '8000', ...was({ inputChars: '500', requestMs: '8000' }) });
    expect(writes()[0]![1]).toEqual({ ref: 'x-1', chatTurnLimits: { inputChars: 600, requestMs: 9000 } });
  });
  it('sends nothing, and says so, when the stored object cannot be read', async () => {
    request.mockImplementation(async () => { throw new Error('socket hang up'); });
    const r = await save({ inputChars: '5' });
    expect(writes()).toHaveLength(0);
    expect(r.status).toBe(502);
    expect(r.data?.uncertain).not.toBe(true); // nothing was sent, so nothing may have committed
    expect(r.data?.chatTurnLimitsError).toMatch(/nothing was saved/i);
  });
  it('sends nothing over a stored value that is not an object', async () => {
    stored = [1, 2];
    expect((await save({ inputChars: '5' })).status).toBe(502);
    expect(writes()).toHaveLength(0);
  });
  it.each([['agent', 'AGENT_NOT_FOUND'], ['app', 'APP_NOT_FOUND']] as const)('a refused read of the %s is mapped like a refused write: nothing is sent', async (subject, code) => {
    request.mockImplementation(async () => { throw gqlError('FORBIDDEN', 'no'); });
    expect((await save({ inputChars: '5' }, subject)).status).toBe(403);
    request.mockImplementation(async () => { throw gqlError(code, 'gone'); });
    expect((await save({ inputChars: '5' }, subject)).status).toBe(404);
    expect(writes()).toHaveLength(0);
  });
  it('an Agent or App the read does not return is a 404, nothing is sent', async () => {
    request.mockImplementation(async () => ({ agent: null, app: null }));
    expect((await save({ inputChars: '5' })).status).toBe(404);
    expect((await save({ inputChars: '5' }, 'app')).status).toBe(404);
    expect(writes()).toHaveLength(0);
  });
  // portal#3511 item 11: App.chatTurnLimits answers null for a plain member's withheld projection, which is not "none set".
  it('does not save over an App view the viewer does not manage (a withheld null reads as none set)', async () => {
    stored = null; manages = false;
    const r = await save({ inputChars: '5' }, 'app');
    expect(r.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });
  it('a stored object holding a key the server does not accept is sent back as stored and the refusal is shown as a form error', async () => {
    stored = { inputChars: 500, criterionChars: 100 };
    writeError = { response: { errors: [serverErrors.errors.unknownKey] } };
    const r = await save({ inputChars: '600', ...was({ inputChars: '500' }) });
    expect(writes()[0]![1]).toEqual({ ref: 'x-1', chatTurnLimits: { inputChars: 600, criterionChars: 100 } });
    expect(r.status).toBe(400);
    expect(r.data?.chatTurnLimitsError).toMatch(/criterionChars/);
    expect(r.data?.chatTurnLimitsFields).toBeUndefined();
  });
});

// portal#3520
describe('a save that changes nothing (portal#3520)', () => {
  const was = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [wasField(k as never), v]));
  it('text that means the stored value (0500 for 500) sends no write and says nothing changed', async () => {
    stored = { inputChars: 500, criterionChars: 100 };
    const r = await save({ inputChars: '0500', ...was({ inputChars: '500' }) });
    expect(writes()).toHaveLength(0);
    expect(r).toEqual({ chatTurnLimitsUnchanged: true, chatTurnLimits: { inputChars: 500, criterionChars: 100 } });
  });
  it('a value that another client has already set is not written again', async () => {
    stored = { inputChars: 600 };
    const r = await save({ inputChars: '600', ...was({ inputChars: '500' }) });
    expect(writes()).toHaveLength(0);
    expect(r).toEqual({ chatTurnLimitsUnchanged: true, chatTurnLimits: { inputChars: 600 } });
  });
  it('clearing a field that is already empty in the store sends nothing either', async () => {
    stored = null;
    expect(await save({ inputChars: '', ...was({ inputChars: '500' }) })).toEqual({ chatTurnLimitsUnchanged: true, chatTurnLimits: null });
    expect(writes()).toHaveLength(0);
  });
  it('a real change is still written', async () => {
    stored = { inputChars: 500 };
    await save({ inputChars: '600', ...was({ inputChars: '500' }) });
    expect(writes()).toHaveLength(1);
  });
  it('the answer carries what the server says it holds after the write, not only what was sent', async () => {
    stored = { inputChars: 500 };
    request.mockImplementation(async (query: string) => {
      if (query === AGENT_CHAT_TURN_LIMITS_READ_QUERY) return { agent: { id: 'x-1', chatTurnLimits: stored } };
      return { updateAgent: { id: 'x-1', chatTurnLimits: { inputChars: 600, requestMs: 7000 } } };
    });
    expect(await save({ inputChars: '600', ...was({ inputChars: '500' }) })).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 600, requestMs: 7000 } });
  });
  it('the answer carries what the server says on an App too', async () => {
    stored = { requestMs: 9000 };
    request.mockImplementation(async (query: string) => {
      if (query === APP_CHAT_TURN_LIMITS_READ_QUERY) return { app: { id: 'x-1', chatTurnLimits: stored, viewerManages: true } };
      return { updateApp: { id: 'x-1', chatTurnLimits: { requestMs: 1234 } } };
    });
    expect(await save({ requestMs: '', ...was({ requestMs: '9000' }) }, 'app')).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: { requestMs: 1234 } });
  });
  // portal#3520, BLIND delta N3: the server's answer is accepted only as a plain object or null.
  it('a null answer after writing a non-empty object is taken as what the server holds: nothing', async () => {
    stored = { inputChars: 500 };
    request.mockImplementation(async (query: string) => {
      if (query === AGENT_CHAT_TURN_LIMITS_READ_QUERY) return { agent: { id: 'x-1', chatTurnLimits: stored } };
      return { updateAgent: { id: 'x-1', chatTurnLimits: null } };
    });
    expect(await save({ inputChars: '600', ...was({ inputChars: '500' }) })).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: null });
  });
  it.each([['a string', 'inputChars=600'], ['an array', [{ inputChars: 600 }]], ['a number', 600]])('an answer that is %s is not taken: the merge that was sent is what the page is told', async (_what, bad) => {
    stored = { inputChars: 500 };
    request.mockImplementation(async (query: string) => {
      if (query === AGENT_CHAT_TURN_LIMITS_READ_QUERY) return { agent: { id: 'x-1', chatTurnLimits: stored } };
      return { updateAgent: { id: 'x-1', chatTurnLimits: bad } };
    });
    expect(await save({ inputChars: '600', ...was({ inputChars: '500' }) })).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 600 } });
  });
  it('the save answers with the object it wrote, so the page can tell its own write from another client\'s', async () => {
    stored = { inputChars: 500, requestMs: 9000 };
    const r = await save({ inputChars: '600', requestMs: '8000', ...was({ inputChars: '500', requestMs: '8000' }) });
    expect(r).toEqual({ chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 600, requestMs: 9000 } });
  });
});

describe('an expired sign-in sends the person to sign in (portal#3511)', () => {
  it.each(['agent', 'app'] as const)('UNAUTHENTICATED on the write of the %s is a redirect to sign-in, back to the page and not the action', async (subject) => {
    writeError = gqlError('UNAUTHENTICATED', 'Authentication required');
    await expect(save({ inputChars: '5' }, subject)).rejects.toMatchObject({ status: 303, location: '/signin?redirect=%2Fapp%2Fagents%2Fx-1%3Ftab%3Dsettings' });
  });
  it('UNAUTHENTICATED on the read is a redirect too, and nothing is written', async () => {
    request.mockImplementation(async () => { throw gqlError('UNAUTHENTICATED', 'Authentication required'); });
    await expect(save({ inputChars: '5' })).rejects.toMatchObject({ status: 303 });
    expect(writes()).toHaveLength(0);
  });
});

describe('platform maximums (portal#3037)', () => {
  it('returns what the server exposes', async () => {
    request.mockResolvedValue({ chatTurnLimitMaximums: { inputChars: 100 } });
    expect(await loadChatTurnLimitMaximums(client)).toEqual({ inputChars: 100 });
  });
  it('says whether the maximums were refused by the server or never reached it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockRejectedValue(new Error('fetch failed'));
    await loadChatTurnLimitMaximums(client);
    request.mockRejectedValue(gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field'));
    await loadChatTurnLimitMaximums(client);
    // portal#3520: the code is a field of one object, not a bare second argument
    expect(warn.mock.calls).toEqual([
      ['[chat-turn-limits] platform maximums unavailable', { code: 'network' }],
      ['[chat-turn-limits] platform maximums unavailable', { code: 'GRAPHQL_VALIDATION_FAILED' }],
    ]);
    warn.mockRestore();
  });
  it('is null when the read fails or the field is missing, never a guessed number', async () => {
    request.mockRejectedValue(new Error('Cannot query field'));
    expect(await loadChatTurnLimitMaximums(client)).toBeNull();
    request.mockResolvedValue({});
    expect(await loadChatTurnLimitMaximums(client)).toBeNull();
  });
});
