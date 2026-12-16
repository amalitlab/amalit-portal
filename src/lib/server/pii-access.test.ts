/**
 * portal#3335 — the personal-data access section's reads and writes: who reads what, each refusal in plain words,
 * the forms' parsing, and that a write sends exactly what the form held.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  APP_PII_ACCESS_LIST_QUERY,
  APP_SECURITY_REVIEWERS_QUERY,
  DELETED_APPS_WITH_RECORD_QUERY,
  PII_ACCESS_RECORDS_QUERY,
  SET_APP_PII_ACCESS_LIST_MUTATION,
  SET_APP_SECURITY_REVIEWERS_MUTATION,
  loadDeletedApps,
  loadPiiAccessPanel,
  parseListForm,
  parseReviewersForm,
  refusalText,
  saveList,
  saveReviewers,
} from './pii-access';
import { APP_VIEWER_MANAGES_QUERY } from './stop-signals';

vi.mock('$lib/server/impersonation-label', () => ({ impersonationLabel: async () => null }));

const request = vi.fn();
const client = { request } as never;
const gqlError = (code: string) => ({ response: { errors: [{ message: 'server words', extensions: { code } }] } });
const form = (pairs: [string, string][]) => { const fd = new FormData(); for (const [k, v] of pairs) fd.append(k, v); return fd; };

function server(over: { manages?: boolean | null; list?: unknown; record?: unknown; reviewers?: unknown } = {}) {
  request.mockImplementation(async (q: string) => {
    const pick = (v: unknown, dflt: unknown) => { const x = v === undefined ? dflt : v; if (x && typeof x === 'object' && 'response' in (x as object)) throw x; return x; };
    if (q === APP_VIEWER_MANAGES_QUERY) return { app: { id: 'a', viewerManages: over.manages === undefined ? true : over.manages } };
    if (q === APP_PII_ACCESS_LIST_QUERY) return pick(over.list, { appPiiAccessList: { revision: 2, entries: [{ kind: 'PATH', pattern: '**/*.csv' }] } });
    if (q === APP_SECURITY_REVIEWERS_QUERY) return pick(over.reviewers, { appSecurityReviewers: [{ userId: 'u1', name: 'Ada' }] });
    if (q === PII_ACCESS_RECORDS_QUERY) return pick(over.record, { piiAccessRecords: { hasMore: false, endCursor: null, items: [] } });
    throw new Error(`unexpected ${q}`);
  });
}
const calls = (q: string) => request.mock.calls.filter((c) => c[0] === q);
beforeEach(() => { request.mockReset(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });

describe('the section panel', () => {
  it('reads nothing until the section is asked for', async () => {
    expect(await loadPiiAccessPanel(false, client, 'a', {} as never)).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
  it('a manager reads the list and the reviewers, and the record is theirs without a probe', async () => {
    server();
    const p = (await loadPiiAccessPanel(true, client, 'a', {} as never))!;
    expect(p.manages).toBe('yes');
    expect(p.reviewers).toMatchObject({ kind: 'ok', value: [{ userId: 'u1', name: 'Ada' }] });
    expect(p.recordReadable).toBe(true);
    expect(calls(PII_ACCESS_RECORDS_QUERY)).toHaveLength(0);
  });
  it('a reviewer who does not manage reads the list, never the reviewers, and the record door shows when a one-row read works', async () => {
    server({ manages: false });
    const p = (await loadPiiAccessPanel(true, client, 'a', {} as never))!;
    expect(p.reviewers).toBeNull();
    expect(calls(APP_SECURITY_REVIEWERS_QUERY)).toHaveLength(0);
    expect(calls(PII_ACCESS_RECORDS_QUERY)[0][1]).toMatchObject({ appRef: 'a', limit: 1 });
    expect(p.recordReadable).toBe(true);
  });
  it('a participant who may not read the record gets no door', async () => {
    server({ manages: false, record: gqlError('APP_NOT_FOUND') });
    expect((await loadPiiAccessPanel(true, client, 'a', {} as never))!.recordReadable).toBe(false);
  });
  it('a person the server does not admit sees not-found, with no probe and no door', async () => {
    server({ manages: false, list: gqlError('APP_NOT_FOUND') });
    const p = (await loadPiiAccessPanel(true, client, 'a', {} as never))!;
    expect(p.list).toEqual({ kind: 'not-found' });
    expect(p.recordReadable).toBe(false);
    expect(calls(PII_ACCESS_RECORDS_QUERY)).toHaveLength(0);
  });
  it('a failed list read is failed, never an empty list', async () => {
    server({ list: gqlError('INTERNAL_SERVER_ERROR') });
    expect((await loadPiiAccessPanel(true, client, 'a', {} as never))!.list).toEqual({ kind: 'failed' });
  });
  it('an unknown manager hint gives no editor and no reviewers read', async () => {
    server({ manages: null });
    const p = (await loadPiiAccessPanel(true, client, 'a', {} as never))!;
    expect(p.manages).toBe('unknown');
    expect(p.reviewers).toBeNull();
  });
});

describe('the list form', () => {
  it('keeps the rows in order and drops a row with no pattern', () => {
    expect(parseListForm(form([['kind', 'PATH'], ['pattern', ' a/** '], ['kind', 'TOOL'], ['pattern', ''], ['kind', 'TOOL'], ['pattern', 'Read']]))).toEqual({
      entries: [{ kind: 'PATH', pattern: 'a/**' }, { kind: 'TOOL', pattern: 'Read' }],
    });
  });
  it('refuses an empty list in the server words for it, before any call', () => {
    const r = parseListForm(form([['kind', 'PATH'], ['pattern', '  ']]));
    expect(r).toMatchObject({ invalid: expect.stringContaining('never emptied') });
  });
  it('refuses more than 200 entries, and a kind that is neither Path nor Tool', () => {
    const many = Array.from({ length: 201 }, (_, i) => [['kind', 'TOOL'], ['pattern', `t${i}`]] as [string, string][]).flat();
    expect(parseListForm(form(many))).toMatchObject({ invalid: expect.stringContaining('200') });
    expect(parseListForm(form([['kind', 'FILE'], ['pattern', 'x']]))).toMatchObject({ invalid: expect.stringContaining('Path or Tool') });
  });
  it('refuses an entry past the server\'s length bound, and a list past 32768 characters together, before any call', () => {
    expect(parseListForm(form([['kind', 'TOOL'], ['pattern', 'x'.repeat(129)]]))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
    expect(parseListForm(form([['kind', 'PATH'], ['pattern', 'x'.repeat(1025)]]))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
    const big = Array.from({ length: 40 }, () => [['kind', 'PATH'], ['pattern', 'y'.repeat(1000)]] as [string, string][]).flat();
    expect(parseListForm(form(big))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
    expect(parseListForm(form([['kind', 'PATH'], ['pattern', 'x'.repeat(1024)]]))).toHaveProperty('entries');
  });
  it('counts code points, as the server does, for each entry and for the list together', () => {
    const astral = '\u{1F512}'; // one code point, two UTF-16 units
    expect(parseListForm(form([['kind', 'TOOL'], ['pattern', astral.repeat(128)]]))).toHaveProperty('entries');
    expect(parseListForm(form([['kind', 'TOOL'], ['pattern', astral.repeat(129)]]))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
    expect(parseListForm(form([['kind', 'PATH'], ['pattern', astral.repeat(1024)]]))).toHaveProperty('entries');
    expect(parseListForm(form([['kind', 'PATH'], ['pattern', astral.repeat(1025)]]))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
    const paths = (n: number) => Array.from({ length: n }, () => [['kind', 'PATH'], ['pattern', astral.repeat(1024)]] as [string, string][]).flat();
    expect(parseListForm(form(paths(32)))).toHaveProperty('entries'); // 32768 exactly
    expect(parseListForm(form([...paths(32), ['kind', 'TOOL'], ['pattern', 'x']]))).toMatchObject({ code: 'PII_ACCESS_LIST_TOO_LARGE' });
  });
  it('an over-long entry is refused by its number and its own limit, not by the list-wide one', () => {
    const tool = parseListForm(form([['kind', 'PATH'], ['pattern', 'a'], ['kind', 'TOOL'], ['pattern', ''], ['kind', 'TOOL'], ['pattern', 'x'.repeat(129)]]));
    expect(tool).toEqual({ invalid: 'Entry 3 is too long. A tool pattern can be at most 128 characters.', code: 'PII_ACCESS_LIST_TOO_LARGE' });
    const path = parseListForm(form([['kind', 'PATH'], ['pattern', 'x'.repeat(1025)]]));
    expect(path).toEqual({ invalid: 'Entry 1 is too long. A path pattern can be at most 1024 characters.', code: 'PII_ACCESS_LIST_TOO_LARGE' });
  });
  it('an invalid kind is INVALID, not the empty-list code', async () => {
    expect(await saveList(client, 'app-1', form([['kind', 'FILE'], ['pattern', 'x']]))).toMatchObject({ ok: false, code: 'INVALID' });
    expect(request).not.toHaveBeenCalled();
  });
  it('a failed read logs the code only, never the error body that may carry record rows', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    server({ record: { response: { errors: [{ message: 'p', extensions: { code: 'X_CODE' } }], data: { piiAccessRecords: { items: [{ path: 'secret/a.csv' }] } } } }, manages: false });
    await loadPiiAccessPanel(true, client, 'a', {} as never);
    const logged = warn.mock.calls.flat().join(' ');
    expect(logged).toContain('failed: X_CODE');
    expect(logged).not.toContain('secret/a.csv');
  });
  it('saving sends exactly the entries and the App, and refusals are plain words', async () => {
    request.mockResolvedValue({});
    const ok = await saveList(client, 'app-1', form([['kind', 'PATH'], ['pattern', 'p']]));
    expect(ok).toMatchObject({ ok: true });
    expect(request).toHaveBeenCalledWith(SET_APP_PII_ACCESS_LIST_MUTATION, { appRef: 'app-1', entries: [{ kind: 'PATH', pattern: 'p' }] });
    for (const code of ['PII_ACCESS_LIST_EMPTY', 'PII_ACCESS_LIST_TOO_LARGE', 'PII_ACCESS_PATTERN_INVALID']) {
      request.mockRejectedValue(gqlError(code));
      const r = await saveList(client, 'app-1', form([['kind', 'PATH'], ['pattern', 'p']]));
      expect(r).toMatchObject({ ok: false, code });
      expect((r as { message: string }).message).not.toContain('server words');
    }
  });
  it('an unknown failure is one fixed sentence, never the server text', async () => {
    request.mockRejectedValue(new Error('SQL exploded'));
    const r = await saveList(client, 'app-1', form([['kind', 'PATH'], ['pattern', 'p']]));
    expect(r).toMatchObject({ ok: false, message: 'Saving failed. Try again.' });
  });
});

describe('the reviewers form', () => {
  it('names each person once, and naming nobody is a valid save', () => {
    expect(parseReviewersForm(form([['userRef', 'u1'], ['userRef', 'u1'], ['userRef', 'u2']]))).toEqual({ userRefs: ['u1', 'u2'] });
    expect(parseReviewersForm(form([]))).toEqual({ userRefs: [] });
  });
  it('refuses more than 20', () => {
    const many = Array.from({ length: 21 }, (_, i) => ['userRef', `u${i}`] as [string, string]);
    expect(parseReviewersForm(form(many))).toEqual({ invalid: expect.stringContaining('20') });
  });
  it('saving sends the references, and an ineligible reviewer is said in plain words', async () => {
    request.mockResolvedValue({});
    await saveReviewers(client, 'app-1', form([['userRef', 'u1']]));
    expect(request).toHaveBeenCalledWith(SET_APP_SECURITY_REVIEWERS_MUTATION, { appRef: 'app-1', userRefs: ['u1'] });
    request.mockRejectedValue(gqlError('SECURITY_REVIEWER_NOT_ELIGIBLE'));
    expect(await saveReviewers(client, 'app-1', form([['userRef', 'u9']]))).toMatchObject({ ok: false, code: 'SECURITY_REVIEWER_NOT_ELIGIBLE' });
  });
  it('an ineligible reviewer is told the rule the server applies, owner and members of a person-owned App included', () => {
    expect(refusalText(gqlError('SECURITY_REVIEWER_NOT_ELIGIBLE')).message).toBe(
      "Someone chosen cannot be a security reviewer of this App. A reviewer is a member of the App's organization or, for an App a person owns, its owner or a member of the App.",
    );
  });
  it('a refusal of the App itself says the person cannot change this', () => {
    expect(refusalText(gqlError('APP_NOT_FOUND'))).toEqual({ code: 'APP_NOT_FOUND', message: 'You cannot change this.' });
  });
});

describe('the deleted Apps that keep a record (portal#3415)', () => {
  it('reads one page by cursor, and nothing but the id, the name at deletion and the deletion time', async () => {
    const page = { hasMore: true, endCursor: 'c1', items: [{ appId: 'a1', name: 'Old', deletedAt: '2026-12-01T00:00:00Z' }] };
    request.mockReset();
    request.mockResolvedValue({ deletedAppsWithPiiAccessRecord: page });
    expect(await loadDeletedApps(client, 'c0')).toEqual({ kind: 'ok', value: page });
    expect(request.mock.calls[0][0]).toBe(DELETED_APPS_WITH_RECORD_QUERY);
    expect(request.mock.calls[0][1]).toEqual({ after: 'c0', limit: 20 });
    expect(DELETED_APPS_WITH_RECORD_QUERY).not.toMatch(/\burn\b/);
  });
  it('asks for the first page with no cursor', async () => {
    request.mockReset();
    request.mockResolvedValue({ deletedAppsWithPiiAccessRecord: { hasMore: false, endCursor: null, items: [] } });
    await loadDeletedApps(client, null);
    expect(request.mock.calls[0][1]).toEqual({ limit: 20 });
  });
  it('a refusal is not-found and any other failure is failed, never an empty page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    request.mockReset();
    request.mockRejectedValue(gqlError('APP_NOT_FOUND'));
    expect(await loadDeletedApps(client, null)).toEqual({ kind: 'not-found' });
    request.mockRejectedValue(gqlError('INTERNAL_SERVER_ERROR'));
    expect(await loadDeletedApps(client, null)).toEqual({ kind: 'failed' });
  });
});
