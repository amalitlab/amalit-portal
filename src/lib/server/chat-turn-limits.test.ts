/**
 * portal#3037 (hadron-server#6103): the save action sends `updateAgent/updateApp(ref, chatTurnLimits)` and nothing else, the object replaces the
 * setting and null (all fields empty) clears it, a malformed value is refused against its field before any request, the server's BAD_USER_INPUT
 * `extensions.field` lands on that field, and the maxima are read at run time (null when the server does not expose them).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadChatTurnLimitMaximums, saveChatTurnLimits } from './chat-turn-limits';
import { UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION, UPDATE_APP_CHAT_TURN_LIMITS_MUTATION } from './queries';

const request = vi.fn();
const client = { request } as never;
beforeEach(() => { request.mockReset(); request.mockResolvedValue({}); });
const fd = (o: Record<string, string>) => async () => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const gqlError = (code: string, message: string, extra: Record<string, unknown> = {}) => ({ response: { errors: [{ message, extensions: { code, ...extra } }] } });
const save = (o: Record<string, string>, subject: 'agent' | 'app' = 'agent') =>
  saveChatTurnLimits({ client, mutation: subject === 'agent' ? UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION : UPDATE_APP_CHAT_TURN_LIMITS_MUTATION, ref: 'x-1', subject, formData: fd(o) }) as Promise<{ status?: number; data?: Record<string, unknown> }>;

describe('save chat turn limits (portal#3037)', () => {
  it('sends exactly ref and the filled fields, on the Agent and on the App', async () => {
    expect(await save({ inputChars: '500', requestMs: '' })).toEqual({ chatTurnLimitsSaved: true });
    expect(request).toHaveBeenCalledWith(UPDATE_AGENT_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { inputChars: 500 } });
    await save({ outputTokens: '64' }, 'app');
    expect(request).toHaveBeenLastCalledWith(UPDATE_APP_CHAT_TURN_LIMITS_MUTATION, { ref: 'x-1', chatTurnLimits: { outputTokens: 64 } });
  });
  it('clears with null when every field is empty (never an omitted variable, which would leave it)', async () => {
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
    const r = (await saveChatTurnLimits({ client, mutation: 'm', ref: 'x', subject: 'agent', formData: async () => { throw new TypeError('bad body'); } })) as { status: number };
    expect(r.status).toBe(400);
    expect(request).not.toHaveBeenCalled();
  });
  it('puts the server refusal on the field it names', async () => {
    request.mockRejectedValue(gqlError('BAD_USER_INPUT', 'Invalid chatTurnLimits.requestMs.', { field: 'requestMs' }));
    const r = await save({ requestMs: '999999999' });
    expect(r.status).toBe(400);
    expect(Object.keys((r.data as { chatTurnLimitsFields: object }).chatTurnLimitsFields)).toEqual(['requestMs']);
  });
  it('shows a refusal that names no field as a form error', async () => {
    request.mockRejectedValue(gqlError('BAD_USER_INPUT', 'chatTurnLimits must be an object.', { field: 'chatTurnLimits' }));
    const r = await save({ inputChars: '5' });
    expect(r.status).toBe(400);
    expect(r.data?.chatTurnLimitsError).toBeTruthy();
  });
  it.each([['agent', 'AGENT_NOT_FOUND'], ['app', 'APP_NOT_FOUND']] as const)('maps FORBIDDEN to 403 and %s not-found to 404', async (subject, code) => {
    request.mockRejectedValueOnce(gqlError('FORBIDDEN', 'no'));
    expect((await save({ inputChars: '5' }, subject)).status).toBe(403);
    request.mockRejectedValueOnce(gqlError(code, 'gone'));
    expect((await save({ inputChars: '5' }, subject)).status).toBe(404);
  });
  it('an unrecognised failure may have committed: 502, uncertain, never "Not saved"', async () => {
    request.mockRejectedValue(new Error('socket hang up'));
    const r = await save({ inputChars: '5' });
    expect(r.status).toBe(502);
    expect(r.data?.uncertain).toBe(true);
  });
});

describe('platform maximums (portal#3037)', () => {
  it('returns what the server exposes', async () => {
    request.mockResolvedValue({ chatTurnLimitMaximums: { inputChars: 100 } });
    expect(await loadChatTurnLimitMaximums(client)).toEqual({ inputChars: 100 });
  });
  it('is null when the read fails or the field is missing, never a guessed number', async () => {
    request.mockRejectedValue(new Error('Cannot query field'));
    expect(await loadChatTurnLimitMaximums(client)).toBeNull();
    request.mockResolvedValue({});
    expect(await loadChatTurnLimitMaximums(client)).toBeNull();
  });
});
