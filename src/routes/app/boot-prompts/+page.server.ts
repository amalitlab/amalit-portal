/**
 * portal#3711: compile and approve boot prompts in bulk. The page offers a person the compiled boot prompts they manage; the work is in
 * `$lib/server/boot-bulk`, which re-reads the list on every action, so nothing the browser sends is trusted beyond which rows and which
 * revision. Every write goes out under the signed-in person's own credential: the page never approves for an agent and neither uses nor
 * asks for a grant (hrn:node:hadronmemory.com:specs:cor:agt:040:18).
 */
import { error, fail, isRedirect, redirect } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { t } from '$lib/i18n/t';
import { ceremonyOrigin, pinCeremonyUrl } from '$lib/ceremony-origin';
import { extractGqlErrorCode } from '$lib/gql-error';
import { parseExpectedRevision } from '$lib/node-revision';
import { signatureRequestRefusalText } from '$lib/node-signatures';
import { deploymentOffersSigning } from '$lib/server/signing-capability';
import { fetchAllItems } from '$lib/server/paginate';
import { ME_QUERY, ORGANIZATIONS_NAV_QUERY, REQUEST_SIGNATURE_MUTATION } from '$lib/server/queries';
import { diffRevisionContent } from '$lib/revision-diff';
import { MAX_SELECTED } from '$lib/boot-bulk';
import {
  TooManyRowsError, approveRows, compileRows, listBulkRows, readPartsOf, readRowChanges, readSignedNodes, reviewRows, type ApprovePick, type BulkClient,
  type BulkScope,
} from '$lib/server/boot-bulk';
import type { Actions, PageServerLoad } from './$types';

const signedOut = () => fail(401, { error: t('boot.bulk.signed-out', 'Your session has ended. Sign in again, then come back to this page.') });
const readFailed = () => fail(503, { error: t('boot.bulk.read-failed', 'Couldn’t reach the server to find out who you are or what you manage, so nothing was sent. Try again in a moment.') });
const failed = () => fail(500, { error: t('boot.bulk.failed', 'Something went wrong, and the page can’t say what was done. Reload the page to see where each prompt stands before trying again.') });
const tooMany = () => fail(400, { error: t('boot.bulk.too-many', 'That is more rows than the page lists. Reload the page and select again.') });

/**
 * Who is asking and which organisations they belong to, read from the server with their own token, in the load and in every action
 * alike: nothing here comes from the browser, and an action has no parent layout data to borrow. A missing session and a read that failed
 * are different answers: the first sends the person to sign in, the second says the server could not be reached.
 */
async function scopeOf(token: string | null | undefined): Promise<BulkScope | 'signed-out' | 'failed'> {
  if (!token) return 'signed-out';
  const client = gqlClient(token);
  try {
    const me = await client.request<{ me: { id: string } | null }>(ME_QUERY);
    if (!me.me?.id) return 'signed-out';
    const orgs = await fetchAllItems<{ id: string }>(client, ORGANIZATIONS_NAV_QUERY, 'organizations');
    return { userId: me.me.id, orgIds: orgs.map((o) => o.id) };
  } catch (e) {
    // A token the server rejects is a signed-out session; anything else is a server that could not be asked.
    return extractGqlErrorCode(e) === 'UNAUTHENTICATED' ? 'signed-out' : 'failed';
  }
}

export const load: PageServerLoad = async ({ locals }) => {
  const scope = await scopeOf(locals.token);
  if (scope === 'signed-out') redirect(303, `/signin?redirect=${encodeURIComponent('/app/boot-prompts')}`);
  if (scope === 'failed') error(503, t('boot.bulk.read-failed', 'Couldn’t reach the server to find out who you are or what you manage, so nothing was sent. Try again in a moment.'));
  const client = gqlClient(locals.token) as unknown as BulkClient;
  const signing = await deploymentOffersSigning(locals.token);
  const { rows, complete } = await listBulkRows(client, scope);
  const shown = rows.slice(0, MAX_SELECTED * 20);
  const signed = signing
    ? await readSignedNodes(client, shown.filter((r) => r.compiled?.approval === 'approved' && !r.leftOut).map((r) => r.compiled!.id))
    : new Map<string, boolean>();
  // portal#3730: "changed since the last compile", for the prompts this person can act on. A server without the field (older than
  // amalit-server#9124) answers the first call with its typed "unknown field" error, and then there is no column and nothing more is asked.
  const changed = await readRowChanges(client, shown.filter((r) => r.compiled && !r.leftOut).map((r) => r.compiled!.id));
  return {
    rows: shown,
    complete: complete && shown.length === rows.length,
    changesServed: changed.served,
    // By the compiled prompt's node id; a prompt the server said nothing about has no entry, which the page shows as blank.
    changes: Object.fromEntries(changed.changes),
    signing,
    // Only a CURRENT signature is a yes; a node the read said nothing about is not claimed either way.
    signedNodes: Object.fromEntries(signed),
    maxSelected: MAX_SELECTED,
  };
};

const keysOf = (fd: FormData): string[] => fd.getAll('key').filter((v): v is string => typeof v === 'string');

export const actions: Actions = {
  compile: async ({ request, locals }) => {
    const scope = await scopeOf(locals.token);
    if (scope === 'signed-out') return signedOut();
    if (scope === 'failed') return readFailed();
    const keys = keysOf(await request.formData());
    if (keys.length === 0) return fail(400, { error: t('boot.bulk.none-selected', 'Select at least one prompt first.') });
    try {
      return { outcomes: await compileRows(gqlClient(locals.token) as unknown as BulkClient, scope, keys) };
    } catch (e) {
      return e instanceof TooManyRowsError ? tooMany() : failed();
    }
  },

  review: async ({ request, locals }) => {
    const scope = await scopeOf(locals.token);
    if (scope === 'signed-out') return signedOut();
    if (scope === 'failed') return readFailed();
    const keys = keysOf(await request.formData());
    if (keys.length === 0) return fail(400, { error: t('boot.bulk.none-selected', 'Select at least one prompt first.') });
    let r;
    try {
      r = await reviewRows(gqlClient(locals.token) as unknown as BulkClient, scope, keys);
    } catch (e) {
      return e instanceof TooManyRowsError ? tooMany() : failed();
    }
    return {
      review: r.entries.map((e) => ({
        key: e.key, nodeId: e.nodeId, revision: e.revision, approvedRevision: e.approvedRevision, beforeUnreadable: e.beforeUnreadable,
        kind: e.row.kind, agent: e.row.agent, app: e.row.app, worker: e.row.worker, compiledUrn: e.row.compiled?.urn ?? null,
        // A prompt never approved has nothing to compare: its whole text is what is being approved.
        diff: e.approvedRevision === null ? null : diffRevisionContent(e.before, e.after),
        text: e.after,
      })),
      outcomes: r.skipped,
    };
  },

  approve: async ({ request, locals }) => {
    const scope = await scopeOf(locals.token);
    if (scope === 'signed-out') return signedOut();
    if (scope === 'failed') return readFailed();
    const picks: ApprovePick[] = [];
    for (const v of (await request.formData()).getAll('pick')) {
      // `key|nodeId|revision`: the revision is the one the review showed, and nothing else decides it.
      const [key, nodeId, rev, ...rest] = String(v).split('|');
      const revision = parseExpectedRevision(rev ?? null);
      if (!key || !nodeId || revision === null || rest.length) return fail(400, { error: t('boot.bulk.stale-form', 'Reload the page: this form no longer matches what is on screen.') });
      picks.push({ key, nodeId, revision });
    }
    if (picks.length === 0) return fail(400, { error: t('boot.bulk.none-selected', 'Select at least one prompt first.') });
    try {
      return { outcomes: await approveRows(gqlClient(locals.token) as unknown as BulkClient, scope, picks) };
    } catch (e) {
      return e instanceof TooManyRowsError ? tooMany() : failed();
    }
  },

  /**
   * portal#3730: the parts of one compiled prompt, for the "Parts" view. Read-only, and the server decides what this person may see: a
   * prompt they cannot read gets no entry, which comes back as "none" without saying why. So the id the browser sends is a question, not
   * a claim, and nothing here is judged against the list.
   */
  parts: async ({ request, locals }) => {
    const scope = await scopeOf(locals.token);
    if (scope === 'signed-out') return signedOut();
    if (scope === 'failed') return readFailed();
    const nodeId = String((await request.formData()).get('nodeId') ?? '');
    if (!nodeId || nodeId.length > 200) return fail(400, { error: t('boot.bulk.stale-form', 'Reload the page: this form no longer matches what is on screen.') });
    const { served, view } = await readPartsOf(gqlClient(locals.token) as unknown as BulkClient, nodeId);
    if (!served) return fail(404, { error: t('boot.bulk.parts.not-offered', 'This server does not offer the parts of a prompt yet.') });
    return { parts: view };
  },

  /** One signing request for one prompt, then the server's own page: this page never collects a signature, and there is no bulk one. */
  sign: async ({ request, locals }) => {
    const scope = await scopeOf(locals.token);
    if (scope === 'signed-out') return signedOut();
    if (scope === 'failed') return readFailed();
    if (!(await deploymentOffersSigning(locals.token))) {
      return fail(400, { error: t('node.signatures.request.not-offered', 'This deployment does not offer node signing.') });
    }
    const fd = await request.formData();
    const key = String(fd.get('key') ?? '');
    const nodeId = String(fd.get('nodeId') ?? '');
    const revision = parseExpectedRevision(fd.get('revision'));
    if (!key || !nodeId || revision === null) return fail(400, { error: t('boot.bulk.stale-form', 'Reload the page: this form no longer matches what is on screen.') });
    const client = gqlClient(locals.token) as unknown as BulkClient;
    // The prompt must be one this person manages, as the list reads it now.
    const { rows } = await listBulkRows(client, scope);
    const row = rows.find((r) => r.key === key);
    if (!row || row.leftOut || row.compiled?.id !== nodeId) return fail(403, { error: t('boot.bulk.skipped.not-offered', 'Not offered to you: this prompt is not in your list, so nothing was sent for it.') });
    let failure: string | null = null;
    try {
      const r = await client.request(REQUEST_SIGNATURE_MUTATION, { nodeRef: nodeId, expectedRevision: revision });
      const url = pinCeremonyUrl(r.requestNodeSignature.ceremonyUrl, ceremonyOrigin());
      if (url) redirect(303, url);
      failure = t('node.signatures.request.failed', 'Could not start a signing request.');
    } catch (e) {
      if (isRedirect(e)) throw e;
      failure = signatureRequestRefusalText(extractGqlErrorCode(e)) ?? t('node.signatures.request.failed', 'Could not start a signing request.');
    }
    return fail(400, { error: failure });
  },
};
