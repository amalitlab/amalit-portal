import { error, fail, redirect } from '@sveltejs/kit';
import { extractBlockingOrgs, type BlockingOrg } from '$lib/blocking-orgs';
import { freshSignInUrl, isFreshSignInRequired } from '$lib/fresh-sign-in';
import { impersonationReadOnlySentence, isImpersonationReadOnly } from '$lib/impersonation-read-only';
import { passkeyConfirmation } from '$lib/passkey-confirmation';
import { ADMIN_DELETE_DONE_PATH } from '$lib/admin-delete-paths';
import { adminDeleteStrings, ADMIN_DELETE_REASON_MAX } from '$lib/i18n/admin-delete-user-strings';
import { gqlClient } from '$lib/server/api';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import { fetchAllItems } from '$lib/server/paginate';
import { ADMIN_DELETE_USER_MUTATION, HELD_WORKERS_QUERY, USER_PROFILE_QUERY } from '$lib/server/queries';
import type { HeldWorker } from '$lib/components/HeldWorkersTable.svelte';
import type { Actions, PageServerLoad } from './$types';

/**
 * #533 — public user profile page. Shows the target user's public identifiers
 * (avatar + handle). `params.id` is passed to the server's `user(ref:)` read
 * verbatim, which accepts a PK or a `hrn:user:<handle>` URN.
 *
 * Access + existence-hiding live entirely in the server resolver: it returns
 * null both for a nonexistent user and for one the caller can't reach (not
 * self / admin / co-member), so a no-access id 404s exactly like a missing one
 * — no enumeration signal. We deliberately do NOT `.catch` the request into an
 * empty shape (hrn:node:hadronmemory.com:hadron-portal:findings:page-server-silent-catch): a transient GraphQL failure
 * must surface as a 500, distinct from a legitimate not-found.
 */
type PublicUser = {
  id: string;
  handle: string | null;
  urn: string | null;
  githubUsername: string | null;
  avatarUrl: string | null;
};

/** A platform admin: the only caller who is offered, or answered, the deletion of another account (portal#3646). An impersonated session carries no roles. */
const isPlatformAdmin = (roles: string[] | undefined): boolean => roles?.some((r) => r === 'ADMIN' || r === 'OWNER') === true;

/** The one answer anyone but a platform admin gets from the deletion: the page's own not-found, whether or not the user exists. */
const notFound = () => error(404, 'User not found, or you do not have access to it.');

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const { user } = await gqlClient(locals.token).request<{ user: PublicUser | null }>(
    USER_PROFILE_QUERY,
    { ref: params.id },
  );

  if (!user) throw notFound();

  // portal#3646 item 9 (QAHZ a): never on the admin's own row; self-deletion stays at /app/account.
  const canAdminDelete = isPlatformAdmin(locals.user?.roles) && user.id !== locals.user?.id;
  // A fixed boolean, never the query value: back from the fresh sign-in the deletion asked for (portal#3646).
  const reauthDelete = canAdminDelete && url?.searchParams.get('reauth') === 'delete';
  return { user, heldWorkers: await loadHeldWorkers(locals.token, user.id), canAdminDelete, reauthDelete };
};

/** The words the admin typed to confirm: the target's handle (portal#3646). */
const confirmWord = (u: PublicUser): string => u.handle || u.githubUsername || u.id;

export const actions: Actions = {
  /**
   * portal#3646 — a platform admin deletes another account, through deleteUser(userRef, reason). Order matters:
   * 1. Anyone but a platform admin gets the page's own 404 BEFORE anything is read, so no status or text tells a missing
   *    user from an existing one, and a stale non-admin is never offered the fresh sign-in.
   * 2. The target is read by the URL reference, the reason and the typed handle are checked, and the mutation names the
   *    RESOLVED id. Nothing is read again afterwards: the handle is freed by the deletion.
   * 3. The return URL after FRESH_SIGN_IN_REQUIRED holds the target and reauth=delete only. The reason can describe an
   *    abuse report; it never rides a URL.
   */
  deleteUser: async ({ params, request, locals }) => {
    if (!isPlatformAdmin(locals.user?.roles) || !locals.token) throw notFound();
    const data = await request.formData();
    const reason = String(data.get('reason') ?? '').trim();
    const confirm = String(data.get('confirm') ?? '').trim();
    const refuse = (status: number, message: string, extra: { blockingOrgs?: BlockingOrg[] } = {}) =>
      fail(status, { adminDelete: { error: message, reason, blockingOrgs: extra.blockingOrgs ?? ([] as BlockingOrg[]) } });

    const { user } = await gqlClient(locals.token).request<{ user: PublicUser | null }>(USER_PROFILE_QUERY, { ref: params.id });
    if (!user) throw notFound();

    // The admin's own account is not deleted from here (QAHZ a): it is "another account" only by reference, and would
    // need a reason and an audit record for an act the account page already owns. Refused before the form is read.
    if (user.id === locals.user?.id) return refuse(403, adminDeleteStrings.errorOwnAccount());

    // The page rendered THIS account. A handle can be freed and held by someone else before the form is sent, so the
    // account the admin looked at is the only one this deletes (portal#3646).
    if (String(data.get('userId') ?? '') !== user.id) return refuse(409, adminDeleteStrings.errorChanged());
    const length = [...reason].length;
    if (length < 1) return refuse(400, adminDeleteStrings.errorReasonRequired());
    if (length > ADMIN_DELETE_REASON_MAX) return refuse(400, adminDeleteStrings.errorReasonTooLong(ADMIN_DELETE_REASON_MAX));
    const word = confirmWord(user);
    if (confirm !== word) return refuse(400, adminDeleteStrings.errorConfirmMismatch(word));

    try {
      const answer = await gqlClient(locals.token).request<{ deleteUser: boolean }>(ADMIN_DELETE_USER_MUTATION, { userRef: user.id, reason });
      // Deleted is the mutation's answer, never the absence of an error.
      if (answer?.deleteUser !== true) return refuse(500, adminDeleteStrings.errorGeneric());
    } catch (e: unknown) {
      // Where the server asks the admin for their own passkey the account is NOT deleted in the call.
      const deleteConfirmation = passkeyConfirmation(e);
      if (deleteConfirmation) return { deleteConfirmation };
      if (isFreshSignInRequired(e)) redirect(303, freshSignInUrl(`/app/user/${encodeURIComponent(user.id)}?reauth=delete`, 'delete-other-account'));
      if (isImpersonationReadOnly(e)) return refuse(403, impersonationReadOnlySentence());
      const code = extractGqlErrorCode(e);
      // The server's own refusal of a caller who is no admin: the same answer as everywhere else.
      if (code === 'FORBIDDEN') throw notFound();
      if (code === 'SOLE_ORG_OWNER') {
        const blockingOrgs = extractBlockingOrgs(e);
        // The server's own sentence introduces its list. With no list to show, a sentence that ends in a colon would promise
        // one, so the portal's own no-colon words stand in.
        const text = blockingOrgs.length
          ? extractGqlError(e, adminDeleteStrings.errorSoleOrgOwner(), ['SOLE_ORG_OWNER'])
          : adminDeleteStrings.errorSoleOrgOwnerNoList();
        return refuse(409, text, { blockingOrgs });
      }
      return refuse(code === 'BAD_USER_INPUT' ? 400 : 500, extractGqlError(e, adminDeleteStrings.errorGeneric(), ['BAD_USER_INPUT']));
    }
    // The page's own script asked for the answer (kit's enhance sets this header) and shows it in place. A plain form post
    // has no script to do that, and re-rendering this route would read the deleted account by its reference and 404 over the
    // success. It goes to a page that reads nothing and puts nothing about the account in the URL (portal#3690).
    if (request.headers.get('x-sveltekit-action') !== 'true') redirect(303, ADMIN_DELETE_DONE_PATH);
    return { deleted: { id: user.id } };
  },
};

type HeldWorkersResult = { ok: true; items: HeldWorker[] } | { ok: false; detail: string };

/**
 * #919 — the Workers tab. Selected by the resolved user's id, never the URL
 * ref, and paged to COMPLETION (`fetchAllItems`): the server caps a page at
 * 200 and orders oldest-first, so one request left every newer worker
 * unreachable by the grid (@codex on #930). A failed read is REPORTED on the
 * tab (`ok: false`), not folded into an empty roster that would claim the user
 * holds nothing (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch);
 * the profile itself still renders.
 */
async function loadHeldWorkers(token: string | null | undefined, userId: string): Promise<HeldWorkersResult> {
  try {
    const items = await fetchAllItems<HeldWorker>(gqlClient(token), HELD_WORKERS_QUERY, 'heldWorkers', { userRef: userId });
    return { ok: true, items };
  } catch (e) {
    console.error('[user profile] heldWorkers failed:', e);
    return { ok: false, detail: extractGqlError(e, 'The workers could not be loaded') };
  }
}
