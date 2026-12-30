/**
 * #668 — the principal's memory-share controls.
 *
 * The load is itself an authorization check (`Memory.shares` is
 * principal/org-admin only), and the three actions each key on a grantee
 * reference. The assertions below concentrate on the two things that can go
 * wrong quietly:
 *
 *   1. `shares: null` (the server declined) collapsing into `[]` (nobody has
 *      access) — a fact about the request rendered as a fact about the memory.
 *   2. a BLANK granteeRef reaching `deleteMemoryShare`, where omitting the ref
 *      is the caller's own "leave" path — so an empty value does not fail, it
 *      deletes a different row and reports success.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectDistinctFormIds } from '$lib/test/expectDistinctFormIds';
import { updateShareEndSchema } from './schema';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));

beforeEach(() => {
  mockRequest.mockReset();
});

async function importMod() {
  return import('./+page.server');
}

function ev(fields: Record<string, string> = {}, memId = 'mem-1') {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return {
    params: { id: memId },
    locals: { token: 'test-token' },
    request: { formData: async () => fd },
  } as never;
}

function loadEv(memId = 'mem-1') {
  return { params: { id: memId }, locals: { token: 'test-token' } } as never;
}

const memory = (over: Record<string, unknown> = {}) => ({
  id: 'mem-1',
  name: 'Notes',
  urn: 'hrn:mem:acme.com:notes',
  class: 'personal',
  userId: 'owner-1',
  shareable: true,
  shares: [],
  ...over,
});

// portal#3741: the roster comes through `sharesPage`, a second read after the memory itself.
const sharesReply = (items: unknown[] = []) => ({ memory: { id: 'mem-1', sharesPage: { items, total: items.length, hasMore: false } } });

const share = (over: Record<string, unknown> = {}) => ({
  role: 'reader',
  createdAt: '1789430400000',
  updatedAt: null,
  grantee: { id: 'u-2', urn: 'hrn:user:ada', handle: 'ada', name: 'Ada', email: 'ada@x.test', avatarUrl: null },
  grantor: { id: 'owner-1', urn: 'hrn:user:holger', handle: 'holger', name: 'Holger' },
  ...over,
});

function formOf(result: unknown) {
  return (result as { data?: { form?: { valid?: boolean; message?: unknown; errors?: Record<string, string[]> } };
                     form?: { valid?: boolean; message?: unknown; errors?: Record<string, string[]> } } | undefined)
    ?.data?.form ?? (result as { form?: { valid?: boolean; message?: unknown; errors?: Record<string, string[]> } } | undefined)?.form;
}

describe('share load()', () => {
  // portal#3737 (blind P2): the page's Share note is keyed on `isEncrypted`, and the render tests inject it, so
  // these two pin the loader half: the query asks for it and the loader hands it through untouched.
  it('hands the memory\'s isEncrypted through to the page data', async () => {
    mockRequest.mockResolvedValueOnce({ memory: memory({ isEncrypted: true }) }).mockResolvedValueOnce(sharesReply());
    const { load } = await importMod();
    const res = (await load(loadEv())) as { shareMemory: { isEncrypted: boolean } };
    expect(res.shareMemory.isEncrypted).toBe(true);
  });

  it('the share query selects isEncrypted on the memory', async () => {
    const q = await import('$lib/server/queries');
    expect(q.MEMORY_SHARES_QUERY).toMatch(/memory\(ref: \$ref\) \{[^}]*\bisEncrypted\b/s);
  });

  it('returns the shares the server gave it', async () => {
    mockRequest.mockResolvedValueOnce({ memory: memory() }).mockResolvedValueOnce(sharesReply([share()]));
    const { load } = await importMod();

    const res = (await load(loadEv())) as { shares: unknown[] | null; shareMemory: { shareable: boolean } };
    expectDistinctFormIds(res, 4);

    expect(res.shares).toHaveLength(1);
    expect(res.shareMemory.shareable).toBe(true);
  });

  it('hands the page the memory PRINCIPAL, which is what entitlement is decided on', async () => {
    // @codex P1 on #839: `Memory.shares` is non-null and the server returns
    // `[]` to unauthorized callers, so the LIST cannot carry entitlement. The
    // page derives it from `userId` instead, so the loader must pass it
    // through — dropping it would silently make everyone unentitled.
    mockRequest.mockResolvedValueOnce({ memory: memory() }).mockResolvedValueOnce(sharesReply());
    const { load } = await importMod();

    const res = (await load(loadEv())) as { shareMemory: { userId: string | null }; shares: unknown[] };

    expect(res.shareMemory.userId).toBe('owner-1');
    expect(res.shares).toEqual([]);
  });

  it('404s on a missing memory rather than rendering an empty page', async () => {
    mockRequest.mockResolvedValueOnce({ memory: null });
    const { load } = await importMod();

    await expect(load(loadEv())).rejects.toMatchObject({ status: 404 });
  });

  it('does NOT swallow a loader failure into an empty share list', async () => {
    // hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch — a transport error must not render as
    // "shared with nobody".
    mockRequest.mockRejectedValueOnce(new Error('boom'));
    const { load } = await importMod();

    await expect(load(loadEv())).rejects.toThrow();
  });
});

describe('createShare action', () => {
  it('addresses the mutation by the memory’s CANONICAL ID, not the route ref', async () => {
    // @copilot on #839: `[id]` is a ref and may be a URN. The mutation's memoryRef
    // now takes an id or URN (hadron-server#4137), but the page keeps sending the
    // canonical id it resolved, so an unknown memory stays a 404 rather than an
    // indistinguishable FORBIDDEN.
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ id: 'mem-canonical' }) })
      .mockResolvedValueOnce({ createMemoryShare: { memoryShare: { role: 'writer' } } });
    const { actions } = await importMod();

    await actions.createShare(
      ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'writer' }, 'hrn:mem:acme.com:notes'),
    );

    const [, vars] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-canonical', granteeRef: 'u-2', role: 'writer' });
    expect(vars.memoryRef).not.toBe('hrn:mem:acme.com:notes');
    expect(vars).not.toHaveProperty('memoryId');
  });

  it('refuses a blank grantee before calling the server', async () => {
    const { actions } = await importMod();

    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: '  ', role: 'reader' }));

    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('refuses a role outside the server enum', async () => {
    const { actions } = await importMod();

    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'admin' }));

    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it("surfaces the server's refusal verbatim rather than inventing a cause", async () => {
    mockRequest.mockRejectedValueOnce({
      response: { errors: [{ message: 'InvalidMemoryClassForShareError', extensions: { code: 'BAD_USER_INPUT' } }] },
    });
    const { actions } = await importMod();

    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'reader' }));

    expect(formOf(result)?.message).toMatchObject({ type: 'error' });
    expect(JSON.stringify(formOf(result)?.message)).toContain('InvalidMemoryClassForShareError');
  });
});

describe('updateShareRole action', () => {
  it('passes grantee and role through, on the canonical id', async () => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ id: 'mem-canonical' }) })
      .mockResolvedValueOnce({ updateMemoryShareRole: { memoryShare: { role: 'writer' } } });
    const { actions } = await importMod();

    await actions.updateShareRole(
      ev({ _kind: 'updateShareRole', granteeRef: 'u-2', role: 'writer' }, 'hrn:mem:acme.com:notes'),
    );

    const [, vars] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-canonical', granteeRef: 'u-2', role: 'writer' });
  });

  it('refuses a blank grantee', async () => {
    const { actions } = await importMod();
    const result = await actions.updateShareRole(ev({ _kind: 'updateShareRole', granteeRef: '', role: 'writer' }));
    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('revokeShare action', () => {
  it('always sends an explicit granteeRef', async () => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ id: 'mem-canonical' }) })
      .mockResolvedValueOnce({ deleteMemoryShare: { memoryId: 'mem-canonical', granteeId: 'u-2' } });
    const { actions } = await importMod();

    await actions.revokeShare(ev({ _kind: 'revokeShare', granteeRef: 'u-2' }));

    const [, vars] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-canonical', granteeRef: 'u-2' });
    // The ref must be PRESENT and non-empty. Omitting it is the server's
    // "remove my own share" path, so a revoke that lost its ref would delete
    // the caller's row and report success.
    expect(vars.granteeRef).toBeTruthy();
  });

  it.each(['', '   '])('refuses a blank grantee (%j) before the server sees it', async (blank) => {
    // THE test of this page. `deleteMemoryShare` treats an absent granteeRef as
    // "target myself", so a blank one must never become a request: the failure
    // mode is not an error, it is a successful deletion of the wrong row.
    const { actions } = await importMod();

    const result = await actions.revokeShare(ev({ _kind: 'revokeShare', granteeRef: blank }));

    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('rejects a sibling action’s discriminator', async () => {
    const { actions } = await importMod();

    const result = await actions.revokeShare(ev({ _kind: 'createShare', granteeRef: 'u-2' }));

    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });
});

describe('#3342 end time — createShare', () => {
  const FUTURE = '2030-06-15T09:30:00.000Z';
  const run = async (fields: Record<string, string>) => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ id: 'mem-canonical' }) })
      .mockResolvedValueOnce({ createMemoryShare: { memoryShare: { role: 'reader' } } });
    const { actions } = await importMod();
    return actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'reader', ...fields }));
  };

  it('sends the end time when one is given', async () => {
    await run({ endsAt: FUTURE });
    const [, vars] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-canonical', granteeRef: 'u-2', role: 'reader', endsAt: FUTURE });
  });

  it('OMITS endsAt when the field is blank: a new share never ends, and a blank is not null', async () => {
    await run({ endsAt: '' });
    const [, vars] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    expect(vars).not.toHaveProperty('endsAt');
  });

  it.each(['2030-06-15T09:30', 'next friday', '2030-06-15'])('refuses %j before the server sees it: no zone, no instant', async (bad) => {
    const { actions } = await importMod();
    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'reader', endsAt: bad }));
    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('refuses typed text that produced no instant, instead of making a share that never ends (LOCAL, #3446)', async () => {
    const { actions } = await importMod();
    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'reader', endsAt: '', endsAtLocal: '2030-06-15T' }));
    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('accepts the typed text when it came with its instant, and an empty typed text with none', async () => {
    await run({ endsAt: FUTURE, endsAtLocal: '2030-06-15T09:30' });
    await run({ endsAt: '', endsAtLocal: '' });
    const [, a] = mockRequest.mock.calls[1]! as [unknown, Record<string, unknown>];
    const [, b] = mockRequest.mock.calls[3]! as [unknown, Record<string, unknown>];
    expect(a).toHaveProperty('endsAt', FUTURE);
    expect(b).not.toHaveProperty('endsAt');
  });

  it('shows the server’s refusal of a past time verbatim', async () => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory() })
      .mockRejectedValueOnce({ response: { errors: [{ message: 'endsAt must be in the future', extensions: { code: 'BAD_USER_INPUT' } }] } });
    const { actions } = await importMod();
    const result = await actions.createShare(ev({ _kind: 'createShare', granteeRef: 'u-2', role: 'reader', endsAt: '2020-01-01T00:00:00.000Z' }));
    expect(JSON.stringify(formOf(result)?.message)).toContain('endsAt must be in the future');
  });
});

describe('#3342 end time — updateShareEnd', () => {
  const FUTURE = '2030-06-15T09:30:00.000Z';
  const call = async (fields: Record<string, string>, shares: unknown[] = [share({ role: 'writer' })]) => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ id: 'mem-canonical' }) })
      .mockResolvedValueOnce(sharesReply(shares))
      .mockResolvedValueOnce({ updateMemoryShareRole: { memoryShare: { role: 'writer' } } });
    const { actions } = await importMod();
    return actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: 'u-2', ...fields }));
  };

  it('sets or renews: a future instant, with the role the share has now', async () => {
    await call({ endsAt: FUTURE });
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(vars).toEqual({ memoryRef: 'mem-canonical', granteeRef: 'u-2', role: 'writer', endsAt: FUTURE });
  });

  it('reads the role from the loaded share, never from the form: a role changed in another tab is not reverted (#3459)', async () => {
    await call({ endsAt: FUTURE, role: 'reader' }, [share({ role: 'writer' })]);
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(vars).toHaveProperty('role', 'writer');
    mockRequest.mockReset();
    await call({ clear: 'true', role: 'writer' }, [share({ role: 'reader' })]);
    const [, clearVars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(clearVars).toHaveProperty('role', 'reader');
  });

  it.each(['ama', 'urn'])('finds the share by a grantee URN spelled in the %s scheme (portal#3577)', async (scheme) => {
    await call({ endsAt: FUTURE, granteeRef: `${scheme}:user:ada` });
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    // The write names the grantee the form named, and the role of the share found under that spelling (portal#3585).
    expect(vars).toMatchObject({ memoryRef: 'mem-canonical', granteeRef: `${scheme}:user:ada`, role: 'writer' });
  });

  it('finds the share by the grantee’s URN too, and refuses when the memory has no shares list (#3459)', async () => {
    await call({ endsAt: FUTURE, granteeRef: 'hrn:user:ada' });
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(vars).toMatchObject({ memoryRef: 'mem-canonical', granteeRef: 'hrn:user:ada', role: 'writer' });
    mockRequest.mockReset();
    mockRequest.mockResolvedValueOnce({ memory: memory() }).mockResolvedValueOnce({ memory: { id: 'mem-1', sharesPage: null } });
    const { actions } = await importMod();
    const result = (await actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: 'u-2', endsAt: FUTURE }))) as { status?: number };
    expect(result.status).toBe(404);
    expect(mockRequest).toHaveBeenCalledTimes(2);
  });

  it('lets the portal’s own 404 for a missing memory through, not a 500 about the end time (#3459)', async () => {
    mockRequest.mockResolvedValueOnce({ memory: null });
    const { actions } = await importMod();
    await expect(actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: 'u-2', endsAt: FUTURE }))).rejects.toMatchObject({ status: 404 });
  });

  it('takes no role field at all', async () => {
    const result = await call({ endsAt: FUTURE });
    expect(formOf(result)?.valid).toBe(true);
    expect(Object.keys(updateShareEndSchema.shape)).not.toContain('role');
  });

  it('refuses a grantee that is not among the memory’s shares, writing nothing (#3459)', async () => {
    const result = (await call({ endsAt: FUTURE, granteeRef: 'u-9' })) as { status?: number };
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(result.status).toBe(404);
  });

  it('clears only on an explicit clear, and then sends null, not an omission', async () => {
    await call({ clear: 'true' });
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(vars).toHaveProperty('endsAt', null);
  });

  it('Clear wins over the time the form was seeded with: an untouched form pressed on Clear still clears', async () => {
    await call({ endsAt: FUTURE, clear: 'true' });
    const [, vars] = mockRequest.mock.calls[2]! as [unknown, Record<string, unknown>];
    expect(vars).toHaveProperty('endsAt', null);
  });

  it.each([
    ['a blank field', { endsAt: '' }],
    ['no field at all', {}],
    ['a time with no zone', { endsAt: '2030-06-15T09:30' }],
    ['typed text and no instant', { endsAt: '', endsAtLocal: '2030-06-15T' }],
    ['a clear that is not literally true', { clear: 'yes' }],
  ])('refuses %s before the server sees it: an accidental clear must never lift the limit', async (_n, fields) => {
    const { actions } = await importMod();
    const result = await actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: 'u-2', ...fields }));
    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('refuses a blank grantee', async () => {
    const { actions } = await importMod();
    const result = await actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: ' ', endsAt: FUTURE }));
    expect(formOf(result)?.valid).toBe(false);
    expect(mockRequest).not.toHaveBeenCalled();
  });

  const refused = (code: string) => ({ response: { errors: [{ message: 'endsAt must be in the future', extensions: { code } }] } });
  const past = async (error: unknown) => {
    mockRequest
      .mockResolvedValueOnce({ memory: memory({ shares: [share({ role: 'writer' })] }) })
      .mockRejectedValueOnce(error);
    const { actions } = await importMod();
    return (await actions.updateShareEnd(ev({ _kind: 'updateShareEnd', granteeRef: 'u-2', endsAt: '2020-01-01T00:00:00.000Z' }))) as { status?: number; data?: { form?: { message?: unknown } } };
  };

  it('shows the server’s refusal of a past time verbatim, as a 400 (#3459)', async () => {
    const result = await past(refused('BAD_USER_INPUT'));
    expect(JSON.stringify(result.data?.form?.message)).toContain('endsAt must be in the future');
    expect(result.status).toBe(400);
  });

  it('answers 400 on the refusal CODE, not on its wording, and keeps 500 for any other failure (#3459)', async () => {
    const other = await past(refused('INTERNAL_SERVER_ERROR'));
    expect(other.status).toBe(500);
    mockRequest.mockReset();
    const worded = await past({ response: { errors: [{ message: 'some other words', extensions: { code: 'BAD_USER_INPUT' } }] } });
    expect(worded.status).toBe(400);
  });
});

describe('#3342 end time — documents', () => {
  it('the list reads endsAt and ended', async () => {
    const q = await import('$lib/server/access-list-pages');
    expect(q.MEMORY_SHARES_PAGE_QUERY).toMatch(/items \{[^}]*\bendsAt\b[^}]*\bended\b/s);
  });

  it('create takes an optional DateTime endsAt', async () => {
    const q = await import('$lib/server/queries');
    expect(q.CREATE_MEMORY_SHARE_MUTATION).toContain('$endsAt: DateTime');
    expect(q.CREATE_MEMORY_SHARE_MUTATION).toContain('endsAt: $endsAt');
  });

  it('the role-only document does NOT mention endsAt, so a role change cannot touch the end time', async () => {
    const q = await import('$lib/server/queries');
    expect(q.UPDATE_MEMORY_SHARE_ROLE_MUTATION).not.toContain('endsAt');
  });

  it('the end-time document is its own, and carries endsAt through updateMemoryShareRole', async () => {
    const q = await import('$lib/server/queries');
    expect(q.UPDATE_MEMORY_SHARE_END_MUTATION).toContain('$endsAt: DateTime');
    expect(q.UPDATE_MEMORY_SHARE_END_MUTATION).toContain('updateMemoryShareRole(memoryRef: $memoryRef, granteeRef: $granteeRef, role: $role, endsAt: $endsAt)');
  });
});

describe('share mutation documents (hadron-server#4137, portal#2455)', () => {
  it('create and update-role take memoryRef and granteeRef as ID!, never memoryId', async () => {
    const q = await import('$lib/server/queries');
    for (const [doc, field] of [
      [q.CREATE_MEMORY_SHARE_MUTATION, 'createMemoryShare'],
      [q.UPDATE_MEMORY_SHARE_ROLE_MUTATION, 'updateMemoryShareRole'],
    ] as const) {
      expect(doc).toContain('($memoryRef: ID!, $granteeRef: ID!, $role: MemoryShareRole!');
      expect(doc).toContain(`${field}(memoryRef: $memoryRef, granteeRef: $granteeRef, role: $role`);
      expect(doc).not.toContain('memoryId');
    }
  });
});
