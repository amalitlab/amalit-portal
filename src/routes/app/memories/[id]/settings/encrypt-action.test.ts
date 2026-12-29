/**
 * #3736 part 2 — the `encrypt` action.
 *
 * The secret is the whole risk of this action, so what is pinned here is where
 * it may NOT be: not in the GraphQL variables or document (hrn:node:hadronmemory.com:specs:cor:sec:040:04: a key
 * is never a field on an operation), not in anything returned to the browser
 * (superforms returns `form.data` on every path), and not in an error message
 * (graphql-request packs the request into a transport error's message).
 * It travels in one place: the x-amalit-memory-keys header, as the strict
 * owner's one entry, with `encryptMemory` as the operation's sole root field.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/authored-images', () => ({ loadAuthoredImageSetting: vi.fn().mockResolvedValue(null) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/server/paginate', () => ({ fetchAllItems: vi.fn() }));

import { ENCRYPT_MEMORY_MUTATION } from '$lib/server/queries';

beforeEach(() => {
  mockRequest.mockReset();
});

async function importActions() {
  return (await import('./+page.server')).actions;
}

function encryptEv(fields: Record<string, string>, memId = 'mem-id-abc') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return {
    params: { id: memId },
    locals: { token: 'test-token' },
    request: { formData: async () => fd },
  } as Parameters<Awaited<ReturnType<typeof importActions>>['encrypt']>[0];
}

const PASS = 'correct horse battery staple';
const KEY = btoa('A'.repeat(32));
const passFields = { _kind: 'encryptMemory', mode: 'passphrase', passphrase: PASS, passphraseConfirm: PASS, confirmIrreversible: 'true' };
const keyFields = { _kind: 'encryptMemory', mode: 'dataKey', dataKey: KEY, confirmIrreversible: 'true' };

function returned(result: unknown) {
  const r = result as { data?: { form?: { data?: Record<string, unknown>; message?: { text?: string; type?: string } } }; form?: { data?: Record<string, unknown>; message?: { text?: string; type?: string } } };
  const form = r.data?.form ?? r.form;
  return { data: form?.data ?? {}, message: form?.message };
}
function refusal(message: string, code: string, extensions: Record<string, unknown> = {}) {
  return Object.assign(new Error('request failed'), { response: { errors: [{ message, extensions: { code, ...extensions } }] }, request: { query: 'q', variables: {} } });
}
function statusOf(result: unknown) {
  return (result as { status?: number }).status;
}

describe('the encryptMemory operation', () => {
  it('takes only the memory ref and is its own sole root field', () => {
    expect(ENCRYPT_MEMORY_MUTATION).toMatch(/mutation EncryptMemory\(\$memoryRef: ID!\)/);
    expect(ENCRYPT_MEMORY_MUTATION).toContain('encryptMemory(memoryRef: $memoryRef)');
    expect(ENCRYPT_MEMORY_MUTATION).not.toMatch(/passphrase|dataKey/i);
    // The action reports success only when this comes back true, so it must be selected.
    expect(ENCRYPT_MEMORY_MUTATION).toMatch(/encryptMemory\(memoryRef: \$memoryRef\) \{[^}]*\bisEncrypted\b/);
    expect(ENCRYPT_MEMORY_MUTATION.match(/encryptMemory\(/g)).toHaveLength(1);
  });
});

describe('where the secret goes', () => {
  it('sends a passphrase only in the x-amalit-memory-keys header, as one entry naming the memory', async () => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'mem-y', isEncrypted: true } });
    await (await importActions()).encrypt(encryptEv(passFields, 'mem-y'));

    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [doc, vars, headers] = mockRequest.mock.calls[0]!;
    expect(vars).toEqual({ memoryRef: 'mem-y' });
    expect(JSON.stringify([doc, vars])).not.toContain(PASS);
    expect(JSON.parse(headers['x-amalit-memory-keys'])).toEqual([{ memory: 'mem-y', passphrase: PASS }]);
  });

  it('sends a data key alone in dataKey mode, never a passphrase left over from the other mode', async () => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } });
    await (await importActions()).encrypt(encryptEv({ ...keyFields, passphrase: PASS, passphraseConfirm: PASS }));

    const [, vars, headers] = mockRequest.mock.calls[0]!;
    expect(vars).toEqual({ memoryRef: 'mem-id-abc' });
    expect(JSON.parse(headers['x-amalit-memory-keys'])).toEqual([{ memory: 'mem-id-abc', dataKey: KEY }]);
  });

  it('does not call the server when validation fails', async () => {
    const result = await (await importActions()).encrypt(encryptEv({ _kind: 'encryptMemory', mode: 'passphrase', passphrase: 'short', confirmIrreversible: 'true' }));
    expect(mockRequest).not.toHaveBeenCalled();
    expect((result as { status?: number }).status).toBe(400);
  });
});

describe('what comes back to the browser', () => {
  it.each([
    ['success', () => mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } }), passFields],
    ['success in dataKey mode', () => mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } }), keyFields],
    ['a server refusal', () => mockRequest.mockRejectedValueOnce(refusal('Only the memory owner may encrypt it.', 'FORBIDDEN')), passFields],
    ['a lost response', () => mockRequest.mockRejectedValueOnce(new Error('socket hang up')), passFields],
    ['mismatched confirmation', () => undefined, { ...passFields, passphraseConfirm: 'something else' }],
    ['no confirmation', () => undefined, { ...passFields, confirmIrreversible: 'false' }],
    ['a bad data key', () => undefined, { ...keyFields, dataKey: 'not-base64!!' }],
  ])('returns no secret on %s', async (_what, arrange, fields) => {
    arrange();
    const result = await (await importActions()).encrypt(encryptEv(fields));
    const { data } = returned(result);
    expect(data).toHaveProperty('mode');
    expect(data.passphrase).toBe('');
    expect(data.passphraseConfirm).toBe('');
    expect(data.dataKey).toBe('');
    // The returned form is applied after the client's own clear, so a ticked confirmation here survives a refusal.
    expect(data.confirmIrreversible).toBe(false);
    const wire = JSON.stringify(result);
    expect(wire).not.toContain(PASS);
    expect(wire).not.toContain(KEY);
  });

  it('does not put a transport error’s message in the response: graphql-request packs the request into it', async () => {
    mockRequest.mockRejectedValueOnce(
      Object.assign(new Error(`GraphQL Error (Code: 502): {"request":{"headers":{"X-Amalit-Memory-Keys":"[{\\"passphrase\\":\\"${PASS}\\"}]"}}}`), {
        response: { status: 502 },
        request: { query: 'q', variables: {} },
      }),
    );
    const result = await (await importActions()).encrypt(encryptEv(passFields));
    expect(JSON.stringify(result)).not.toContain(PASS);
    expect(returned(result).message?.text).toContain('we cannot tell you whether the encryption completed');
  });
});

describe('what the person is told', () => {
  it('reports uncertainty, not failure, when the response is lost', async () => {
    mockRequest.mockRejectedValueOnce(new Error('socket hang up'));
    const text = returned(await (await importActions()).encrypt(encryptEv(passFields))).message?.text ?? '';
    expect(text).toContain('we cannot tell you whether the encryption completed');
    expect(text).toContain('do not discard the key');
    expect(text).toContain('use the same key');
    expect(text).not.toContain('nothing changed');
  });

  it.each([
    ['Only the memory owner may encrypt it.', 'FORBIDDEN'],
    ['This personal memory has a Git mirror binding. Remove the binding first.', 'MEMORY_HAS_GIT_MIRROR'],
    ['This memory has shares. Remove the shares first.', 'MEMORY_HAS_SHARES'],
    ['This memory is already encrypted.', 'BAD_USER_INPUT'],
  ])('shows the server’s refusal as returned: %s', async (text, code) => {
    mockRequest.mockRejectedValueOnce(refusal(text, code));
    const message = returned(await (await importActions()).encrypt(encryptEv(passFields))).message;
    expect(message?.type).toBe('error');
    expect(message?.text).toBe(text);
  });

  it('says on success that the key cannot be recovered and the portal cannot open the memory', async () => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } });
    const message = returned(await (await importActions()).encrypt(encryptEv(passFields))).message;
    expect(message?.type).toBe('success');
    expect(message?.text).toContain('cannot recover');
    expect(message?.text).toContain('portal cannot open');
  });
});

describe('a passphrase with characters outside Latin-1', () => {
  // fetch rejects a header value above U+00FF before sending anything, which the
  // catch would report as "cannot tell whether it completed" though nothing was sent.
  it.each(['pässword with € and 日本語 and 😀', 'ordinary ascii passphrase', 'has a \u007f delete character'])('puts only ASCII in the header and restores %s exactly', async (pass) => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } });
    await (await importActions()).encrypt(encryptEv({ ...passFields, passphrase: pass, passphraseConfirm: pass }));
    const value: string = mockRequest.mock.calls[0]![2]['x-amalit-memory-keys'];
    expect(value).toMatch(/^[\x20-\x7e]*$/);
    expect(JSON.parse(value)).toEqual([{ memory: 'mem-id-abc', passphrase: pass }]);
  });
});

describe('an outcome we cannot be sure of', () => {
  it('marks a lost response unconfirmed, so the page stops offering the form', async () => {
    mockRequest.mockRejectedValueOnce(new Error('socket hang up'));
    const message = returned(await (await importActions()).encrypt(encryptEv(passFields))).message as { unconfirmed?: true } | undefined;
    expect(message?.unconfirmed).toBe(true);
  });

  it('treats ENCRYPTION_INCOMPLETE as possibly part done: keep the key, not a refusal', async () => {
    mockRequest.mockRejectedValueOnce(refusal('Encryption is incomplete.', 'ENCRYPTION_INCOMPLETE', { progressCommitted: true, retryable: false }));
    const result = await (await importActions()).encrypt(encryptEv(passFields));
    const message = returned(result).message as { text?: string; unconfirmed?: true } | undefined;
    expect(message?.unconfirmed).toBe(true);
    expect(message?.text).toContain('Keep the key');
    expect(message?.text).toContain('do not use a different one');
    expect(message?.text).toContain('may already be encrypted');
    expect(statusOf(result)).toBe(500);
  });

  it('does not report success when the answer does not say the memory is encrypted', async () => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: false } });
    const message = returned(await (await importActions()).encrypt(encryptEv(passFields))).message as { type?: string; unconfirmed?: true } | undefined;
    expect(message?.type).toBe('error');
    expect(message?.unconfirmed).toBe(true);
  });
});

describe('statuses, form id and the log', () => {
  it('answers a definite refusal with a 4xx and an unknown outcome with a 500', async () => {
    mockRequest.mockRejectedValueOnce(refusal('Only the memory owner may encrypt it.', 'FORBIDDEN'));
    expect(statusOf(await (await importActions()).encrypt(encryptEv(passFields)))).toBe(403);
    mockRequest.mockRejectedValueOnce(new Error('socket hang up'));
    expect(statusOf(await (await importActions()).encrypt(encryptEv(passFields)))).toBe(500);
  });

  it('stamps the returned form with the memory it was for', async () => {
    mockRequest.mockResolvedValueOnce({ encryptMemory: { id: 'm', isEncrypted: true } });
    const result = await (await importActions()).encrypt(encryptEv(passFields, 'mem-zzz'));
    const form = ((result as { data?: { form?: { id?: string } }; form?: { id?: string } }).data?.form ?? (result as { form?: { id?: string } }).form);
    expect(form?.id).toBe('encryptMemory:mem-zzz');
  });

  it('logs the memory and the error code when the outcome is unknown, never the secret', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockRequest.mockRejectedValueOnce(Object.assign(new Error(`boom ${PASS}`), { response: { status: 502 }, request: { query: 'q', variables: {} } }));
    await (await importActions()).encrypt(encryptEv(passFields, 'mem-log'));
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('mem-log');
    expect(logged).not.toContain(PASS);
    spy.mockRestore();
  });
});
