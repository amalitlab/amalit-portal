import { error, fail, redirect } from '@sveltejs/kit';
import { extractBlockingOrgs, type BlockingOrg } from '$lib/blocking-orgs';
import { freshSignInUrl, isFreshSignInRequired } from '$lib/fresh-sign-in';
import { impersonationReadOnlySentence, isImpersonationReadOnly } from '$lib/impersonation-read-only';
import { passkeyConfirmation } from '$lib/passkey-confirmation';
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

  if (!user) throw error(404, 'User not found, or you do not have access to it.');

  const canAdminDelete = isPlatformAdmin(locals.user?.roles);
  // A fixed boolean, never the query value: back from the fresh sign-in the deletion asked for (portal#3646).
  const reauthDelete = canAdminDelete && url?.searchParams.get('reauth') === 'delete';
  return { user, heldWorkers: await loadHeldWorkers(locals.token, user.id), canAdminDelete, reauthDelete };
};

/** The words the admin typed to confirm: the target's handle (portal#3646). */
const confirmWord = (u: PublicUser): string | null => u.handle ?? u.githubUsername ?? null;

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
    const failure = (status: number, error: string, extra: { blockingOrgs?: BlockingOrg[] } = {}) =>
      fail(status, { adminDelete: { error, reason, blockingOrgs: extra.blockingOrgs ?? ([] as BlockingOrg[]) } });

    const { user } = await gqlClient(locals.token).request<{ user: PublicUser | null }>(USER_PROFILE_QUERY, { ref: params.id });
    if (!user) throw notFound();

    const length = [...reason].length;
    if (length < 1) return failure(400, adminDeleteStrings.errorReasonRequired());
    if (length > ADMIN_DELETE_REASON_MAX) return failure(400, adminDeleteStrings.errorReasonTooLong(ADMIN_DELETE_REASON_MAX));
    const word = confirmWord(user);
    if (!word || confirm !== word) return failure(400, adminDeleteStrings.errorConfirmMismatch(word ?? user.id));

    try {
      await gqlClient(locals.token).request(ADMIN_DELETE_USER_MUTATION, { userRef: user.id, reason });
    } catch (e: unknown) {
      // Where the server asks the admin for their own passkey the account is NOT deleted in the call.
      const deleteConfirmation = passkeyConfirmation(e);
      if (deleteConfirmation) return { deleteConfirmation };
      if (isFreshSignInRequired(e)) redirect(303, freshSignInUrl(`/app/user/${encodeURIComponent(user.id)}?reauth=delete`));
      if (isImpersonationReadOnly(e)) return failure(403, impersonationReadOnlySentence());
      const code = extractGqlErrorCode(e);
      // The server's own refusal of a caller who is no admin: the same answer as everywhere else.
      if (code === 'FORBIDDEN') throw notFound();
      if (code === 'SOLE_ORG_OWNER') return failure(409, adminDeleteStrings.errorSoleOrgOwner(), { blockingOrgs: extractBlockingOrgs(e) });
      return failure(code === 'BAD_USER_INPUT' ? 400 : 500, extractGqlError(e, adminDeleteStrings.errorGeneric(), ['BAD_USER_INPUT']));
    }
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
