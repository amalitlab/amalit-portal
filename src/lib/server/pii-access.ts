import type { GraphQLClient } from 'graphql-request';
import { t } from '$lib/i18n/t';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { loadManagesHint } from '$lib/server/stop-signals';
import { impersonationLabel } from '$lib/server/impersonation-label';
import type { ManagesHint } from '$lib/stop-signals/types';
import { MAX_LIST_ENTRIES, MAX_REVIEWERS, type DeletedAppsPage, type ListEntry, type PiiList, type PiiRead, type RecordPage, type Reviewer } from '$lib/pii-access/types';

/**
 * portal#3335 — an App's personal-data access list, security reviewers and record.
 *
 * Who may do what is the server's: the list reads for managers, named reviewers and participants; the reviewers read
 * and both writes are managers acting as themselves; the record reads for managers and named reviewers. Anyone else
 * gets APP_NOT_FOUND, which is a state of the section (`not-found`) and never the App page's 404.
 * `App.viewerManages` is a display hint only.
 */

// Static documents: the GraphQL validator reads them, so no `${}` inside the gql.
export const APP_PII_ACCESS_LIST_QUERY = /* GraphQL */ `
  query AppPiiAccessList($appRef: ID!) {
    appPiiAccessList(appRef: $appRef) { revision entries { kind pattern } }
  }
`;
export const APP_SECURITY_REVIEWERS_QUERY = /* GraphQL */ `
  query AppSecurityReviewers($appRef: ID!) {
    appSecurityReviewers(appRef: $appRef) { userId name }
  }
`;
export const PII_ACCESS_RECORDS_QUERY = /* GraphQL */ `
  query PiiAccessRecords($appRef: ID!, $limit: Int, $after: String) {
    piiAccessRecords(appRef: $appRef, limit: $limit, after: $after) {
      hasMore
      endCursor
      items {
        id kind recordedAt harness toolName path listRevision missedCount gapFirstAt gapLastAt reviewerUserIds sessionId
        actor { id kind name erased }
        entries { kind pattern }
      }
    }
  }
`;
/** portal#3415: the viewer's deleted Apps that still have a record. The id, the name at deletion and the time: the server offers nothing else. */
export const DELETED_APPS_WITH_RECORD_QUERY = /* GraphQL */ `
  query DeletedAppsWithPiiAccessRecord($limit: Int, $after: String) {
    deletedAppsWithPiiAccessRecord(limit: $limit, after: $after) { hasMore endCursor items { appId name deletedAt } }
  }
`;
export const SET_APP_PII_ACCESS_LIST_MUTATION = /* GraphQL */ `
  mutation SetAppPiiAccessList($appRef: ID!, $entries: [PiiAccessListEntryInput!]!) {
    setAppPiiAccessList(appRef: $appRef, entries: $entries) { revision entries { kind pattern } }
  }
`;
export const SET_APP_SECURITY_REVIEWERS_MUTATION = /* GraphQL */ `
  mutation SetAppSecurityReviewers($appRef: ID!, $userRefs: [ID!]!) {
    setAppSecurityReviewers(appRef: $appRef, userRefs: $userRefs) { userId name }
  }
`;

/** The record page's size, and the section's door probe. */
export const RECORD_PAGE_SIZE = 50;

async function readOf<T>(what: string, appRef: string, run: () => Promise<T>): Promise<PiiRead<T>> {
  try {
    return { kind: 'ok', value: await run() };
  } catch (e) {
    if (extractGqlErrorCode(e) === 'APP_NOT_FOUND') return { kind: 'not-found' };
    // The code only: a partial-data GraphQL error can carry record rows (a path, a tool), which logs must not.
    console.warn(`[pii-access] ${what} read for ${appRef} failed: ${extractGqlErrorCode(e) ?? 'no code'}`);
    return { kind: 'failed' };
  }
}

export const loadPiiList = (client: GraphQLClient, appRef: string) =>
  readOf('list', appRef, async () => (await client.request<{ appPiiAccessList: PiiList }>(APP_PII_ACCESS_LIST_QUERY, { appRef })).appPiiAccessList);

export const loadSecurityReviewers = (client: GraphQLClient, appRef: string) =>
  readOf('reviewers', appRef, async () => (await client.request<{ appSecurityReviewers: Reviewer[] }>(APP_SECURITY_REVIEWERS_QUERY, { appRef })).appSecurityReviewers);

export const loadRecordPage = (client: GraphQLClient, appRef: string, after: string | null, limit = RECORD_PAGE_SIZE) =>
  readOf('record', appRef, async () =>
    (await client.request<{ piiAccessRecords: RecordPage }>(PII_ACCESS_RECORDS_QUERY, { appRef, limit, ...(after ? { after } : {}) })).piiAccessRecords);

/** The list's page size: the server's default. */
export const DELETED_APPS_PAGE_SIZE = 20;

/** One page of the viewer's deleted Apps, newest deletion first. A refusal is `not-found` (a session the server will not answer), never an empty page. */
export const loadDeletedApps = (client: GraphQLClient, after: string | null) =>
  readOf('deleted Apps', 'the viewer', async () =>
    (await client.request<{ deletedAppsWithPiiAccessRecord: DeletedAppsPage }>(DELETED_APPS_WITH_RECORD_QUERY, { limit: DELETED_APPS_PAGE_SIZE, ...(after ? { after } : {}) })).deletedAppsWithPiiAccessRecord);

/**
 * The Settings section's data. Managers (by the display hint) get the reviewers and the record's door; anyone else
 * the door only if a one-row read of the record succeeds, so a person who is neither sees none of it.
 */
export async function loadPiiAccessPanel(want: boolean, client: GraphQLClient, appRef: string, locals: App.Locals) {
  if (!want) return null;
  const [list, manages] = await Promise.all([loadPiiList(client, appRef), loadManagesHint(client, appRef)]);
  const manager: ManagesHint = manages;
  const reviewers = manager === 'yes' ? await loadSecurityReviewers(client, appRef) : null;
  let recordReadable = manager === 'yes';
  if (!recordReadable && list.kind !== 'not-found') {
    recordReadable = (await loadRecordPage(client, appRef, null, 1)).kind === 'ok';
  }
  return { list, reviewers, manages: manager, recordReadable, impersonating: await impersonationLabel(locals) };
}
export type PiiAccessPanel = NonNullable<Awaited<ReturnType<typeof loadPiiAccessPanel>>>;

// ── the writes ────────────────────────────────────────────────────────────

export type WriteResult =
  | { ok: true; message: string }
  | { ok: false; code: string; message: string };

const REFUSALS: Record<string, () => string> = {
  PII_ACCESS_LIST_EMPTY: () => t('app.pii.refusal.empty', 'A list can be shortened but never emptied. Keep at least one entry.'),
  PII_ACCESS_LIST_TOO_LARGE: () => t('app.pii.refusal.too-large', 'The list is too large. Keep it to 200 entries and 32768 characters together.'),
  PII_ACCESS_PATTERN_INVALID: () => t('app.pii.refusal.pattern', 'One of the patterns is not valid. A path pattern may use *, ** and ?, nothing else.'),
  SECURITY_REVIEWER_NOT_ELIGIBLE: () => t('app.pii.refusal.reviewer', "Someone chosen cannot be a security reviewer of this App. A reviewer is a member of the App's organization or, for an App a person owns, its owner or a member of the App."),
  APP_NOT_FOUND: () => t('app.pii.refusal.not-found', 'You cannot change this.'),
};
export function refusalText(e: unknown): { code: string; message: string } {
  const code = extractGqlErrorCode(e) ?? 'FAILED';
  return { code, message: (REFUSALS[code] ?? (() => t('app.pii.refusal.failed', 'Saving failed. Try again.')))() };
}

/** The list a form posts: `kind` and `pattern` repeat once per row; a row with no pattern is dropped. */
export function parseListForm(fd: FormData): { entries: ListEntry[] } | { invalid: string; code: string } {
  const kinds = fd.getAll('kind').map(String);
  // The form row each entry came from, so a refusal can name it: blank rows are dropped but still numbered on screen.
  const rows: number[] = [];
  const patterns = fd.getAll('pattern').map((p) => String(p).trim());
  const entries: ListEntry[] = [];
  for (let i = 0; i < patterns.length; i++) {
    if (patterns[i] === '') continue;
    const kind = kinds[i];
    if (kind !== 'PATH' && kind !== 'TOOL') return { invalid: t('app.pii.invalid.kind', 'Choose Path or Tool for every entry.'), code: 'INVALID' };
    entries.push({ kind, pattern: patterns[i] });
    rows.push(i + 1);
  }
  if (entries.length === 0) return { invalid: REFUSALS.PII_ACCESS_LIST_EMPTY(), code: 'PII_ACCESS_LIST_EMPTY' };
  // The server's bounds, said before the call: 200 entries, 1024 characters for a path and 128 for a tool, 32768 together.
  // Counted as the server counts them, in code points of the patterns (kinds do not count), not UTF-16 units.
  const lengths = entries.map((e) => [...e.pattern].length);
  const over = entries.findIndex((e, i) => lengths[i] > (e.kind === 'PATH' ? 1024 : 128));
  if (over >= 0) {
    const n = String(rows[over]);
    const invalid = entries[over].kind === 'PATH'
      ? t('app.pii.invalid.path-length', 'Entry {n} is too long. A path pattern can be at most 1024 characters.', { n })
      : t('app.pii.invalid.tool-length', 'Entry {n} is too long. A tool pattern can be at most 128 characters.', { n });
    return { invalid, code: 'PII_ACCESS_LIST_TOO_LARGE' };
  }
  const total = lengths.reduce((n, l) => n + l, 0);
  if (entries.length > MAX_LIST_ENTRIES || total > 32768) return { invalid: REFUSALS.PII_ACCESS_LIST_TOO_LARGE(), code: 'PII_ACCESS_LIST_TOO_LARGE' };
  return { entries };
}

/** The reviewers a form posts: one `userRef` per person, no repeats. Naming nobody is allowed. */
export function parseReviewersForm(fd: FormData): { userRefs: string[] } | { invalid: string } {
  const userRefs = [...new Set(fd.getAll('userRef').map((u) => String(u).trim()).filter(Boolean))];
  if (userRefs.length > MAX_REVIEWERS) return { invalid: t('app.pii.invalid.reviewers', 'An App names at most 20 security reviewers.') };
  return { userRefs };
}

export async function saveList(client: GraphQLClient, appRef: string, fd: FormData): Promise<WriteResult> {
  const parsed = parseListForm(fd);
  if ('invalid' in parsed) return { ok: false, code: parsed.code, message: parsed.invalid };
  try {
    await client.request(SET_APP_PII_ACCESS_LIST_MUTATION, { appRef, entries: parsed.entries.map((e) => ({ kind: e.kind, pattern: e.pattern })) });
    return { ok: true, message: t('app.pii.saved.list', 'List saved.') };
  } catch (e) {
    return { ok: false, ...refusalText(e) };
  }
}

export async function saveReviewers(client: GraphQLClient, appRef: string, fd: FormData): Promise<WriteResult> {
  const parsed = parseReviewersForm(fd);
  if ('invalid' in parsed) return { ok: false, code: 'INVALID', message: parsed.invalid };
  try {
    await client.request(SET_APP_SECURITY_REVIEWERS_MUTATION, { appRef, userRefs: parsed.userRefs });
    return { ok: true, message: t('app.pii.saved.reviewers', 'Reviewers saved.') };
  } catch (e) {
    return { ok: false, ...refusalText(e) };
  }
}
