import { passkeyConfirmation } from '$lib/passkey-confirmation';
import { impersonationReadOnlySentence, isImpersonationReadOnly } from '$lib/impersonation-read-only';
import { fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { gqlClient } from '$lib/server/api';
import { publicServerBaseUrl } from '$lib/public-server-base-url';
import { deploymentCapabilities } from '$lib/server/signing-capability';
import { accountProfileStrings } from '$lib/i18n/account-profile-strings';
import { nameTakenStrings } from '$lib/i18n/name-taken-strings';
import { DELETE_CONFIRMATION_TOKEN, deleteAccountStrings } from '$lib/i18n/delete-account-strings';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import { freshSignInUrl, isFreshSignInRequired } from '$lib/fresh-sign-in';
import { DELETE_USER_MUTATION, ME_QUERY, UPDATE_MY_PROFILE_MUTATION } from '$lib/server/queries';
import type { UserSummary } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { accountProfileSchema } from './schema';

/** Where a fresh sign-in returns for account deletion: the page, with the confirmation open (portal#3645). */
const DELETE_REAUTH_RETURN = '/app/account?reauth=delete';

/** An org blocking self-deletion: the caller is its sole owner while other
 *  members remain (deleteUser SOLE_ORG_OWNER failure, #662). */
export interface BlockingOrg {
  id: string;
  name: string;
}

/**
 * Pull the blocking-org list out of a SOLE_ORG_OWNER GraphQL error's
 * extensions. The server contract guarantees a list of `{ id, name }` orgs in
 * extensions but doesn't pin the key name, so scan the known candidates first
 * and fall back to the first array of org-shaped entries.
 */
function extractBlockingOrgs(e: unknown): BlockingOrg[] {
  if (!e || typeof e !== 'object' || !('response' in e)) return [];
  const resp = (e as { response?: { errors?: { extensions?: Record<string, unknown> }[] } }).response;
  const extensions = resp?.errors?.[0]?.extensions;
  if (!extensions) return [];
  const isOrgList = (v: unknown): v is BlockingOrg[] =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.every(
      (o) => !!o && typeof o === 'object'
        && typeof (o as BlockingOrg).id === 'string'
        && typeof (o as BlockingOrg).name === 'string',
    );
  for (const key of ['orgs', 'blockingOrgs', 'organizations']) {
    if (isOrgList(extensions[key])) return (extensions[key] as BlockingOrg[]).map(({ id, name }) => ({ id, name }));
  }
  const fallback = Object.values(extensions).find(isOrgList);
  return fallback ? fallback.map(({ id, name }) => ({ id, name })) : [];
}

const accountProfileFormAdapter = zod4(accountProfileSchema);

function profileFormDefaults(user: UserSummary) {
  return {
    name: user.name ?? '',
    handle: user.handle ?? user.githubUsername ?? '',
    email: user.email ?? '',
  };
}

export const load: PageServerLoad = async ({ locals, url }) => {
  // #1117: snapshot before the await. The root layout, loading in parallel,
  // used to null `locals.user` when its own `me` failed (it no longer does),
  // and reading it after the await built a fallback user with no id.
  const sessionUser = locals.user;
  // portal#1022: the capability answer is fetched in parallel with `me` — and
  // unlike every other value on this page it is returned as a STREAMED
  // promise, never awaited here, so a cold or hung capabilities endpoint (up
  // to CAPABILITIES_DEADLINE_MS before it fails closed) cannot hold the
  // profile hostage: the page renders, and the Passkeys section appears when
  // the answer lands. The node view streams the same answer the same way.
  const capabilities = deploymentCapabilities();
  const data = await gqlClient(locals.token)
    .request<{ me: UserSummary | null }>(ME_QUERY)
    // Surface a failed `me` instead of silently blanking the profile. The
    // fallback below merges the JWT's locals.user (name/email), but `handle`
    // isn't in the JWT — so a failed `me` blanks the handle specifically
    // (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch).
    .catch((e) => {
      console.error('[account] `me` query failed — handle will be blank (name/email fall back to the JWT):', e);
      return { me: null as UserSummary | null };
    });
  const user: UserSummary = data.me ?? { ...sessionUser!, handle: null };
  const form = await superValidate(profileFormDefaults(user), accountProfileFormAdapter, { errors: false });
  // portal#1022 links half: the passkey-registration link. The same
  // per-process capability answer the node view uses, so the section appears
  // only while the deployment actually serves the server-hosted page — a
  // switched-off surface must not show that the feature exists (the
  // signature-status rule, applied to this link too). The promise resolves to
  // null then, and the section renders nothing.
  const passkeysUrl = capabilities.then(
    // The path is the server's own registration route (hadron-server
    // src/api/ceremonyClientPages.ts) — the portal links to it, it does not
    // own it. A configured base may legitimately end in a slash, so join with
    // exactly one separator (Dorian's BLIND P3 on #1860).
    (caps) => caps.has('passkey-registration')
      ? `${publicServerBaseUrl().replace(/\/+$/, '')}/passkeys/register`
      : null,
  );
  // portal#3645: back from the fresh sign-in the delete action asked for. A fixed boolean, never the query value.
  return { user, form, passkeysUrl, reauthDelete: url?.searchParams.get('reauth') === 'delete' };
};

export const actions: Actions = {
  update: async ({ request, locals }) => {
    const form = await superValidate(await request.formData(), accountProfileFormAdapter);
    if (!form.valid) return fail(400, { form });

    const name = form.data.name || null;
    const handle = form.data.handle || null;
    const email = form.data.email || null;
    try {
      await gqlClient(locals.token).request(UPDATE_MY_PROFILE_MUTATION, { name, handle, email });
      return message(form, { type: 'success', text: accountProfileStrings.updated() });
    } catch (e: unknown) {
      // #3307: updateMyProfile's only CONFLICT is a handle already taken.
      if (handle && extractGqlErrorCode(e) === 'CONFLICT') {
        return message(form, { type: 'error', text: nameTakenStrings.handle(handle) }, { status: 409 });
      }
      const text = extractGqlError(e, accountProfileStrings.updateFailed(), ['BAD_USER_INPUT', 'FORBIDDEN']);
      // hadron-server#1801: a changed address is refused (BAD_USER_INPUT, nothing
      // written). The page keeps the field read-only, so this only arrives from a
      // stale or hand-built form; say so on the field rather than in a banner.
      // #1080: the server's own words go beside the fixed copy, so a different
      // BAD_USER_INPUT that mentions email (a format check) isn't mislabelled.
      // Any other code stays a banner error, whatever it mentions.
      if (extractGqlErrorCode(e) === 'BAD_USER_INPUT' && /email/i.test(text)) {
        return setError(
          form,
          'email',
          [accountProfileStrings.emailNotChangeable(), accountProfileStrings.serverSaid(text)],
          { status: 400 },
        );
      }
      return message(form, { type: 'error', text }, { status: 500 });
    }
  },

  /**
   * Self-serve account deletion (#662). Plain (non-Superforms) action per the
   * simple-delete-confirmation convention: the only field is the typed
   * `DELETE` confirmation, re-checked server-side. On success the account —
   * and with it the JWT — is gone, so clear the session cookie (same `/` path
   * it was set with in /auth/callback) and land on the public /goodbye page.
   */
  deleteAccount: async ({ request, locals, cookies }) => {
    if (!locals.user || !locals.token) {
      redirect(303, '/signin?redirect=/app/account');
    }
    const confirm = String((await request.formData()).get('confirm') ?? '').trim();
    // Every failure return carries the same { deleteError, blockingOrgs }
    // shape so the generated ActionData exposes both keys uniformly.
    if (confirm !== DELETE_CONFIRMATION_TOKEN) {
      return fail(400, {
        deleteError: deleteAccountStrings.errorConfirmMismatch(),
        blockingOrgs: [] as BlockingOrg[],
      });
    }
    try {
      await gqlClient(locals.token).request(DELETE_USER_MUTATION);
    } catch (e: unknown) {
      // portal#3312: where the server asks for a passkey the account is NOT deleted in the call. Keep the session and
      // the page: the deletion happens on the server's confirmation page, and only then is this session gone.
      const deleteConfirmation = passkeyConfirmation(e);
      if (deleteConfirmation) return { deleteConfirmation };
      // portal#3645: the sign-in is older than the server's window, so nothing was deleted. Sign in again and come back to
      // the confirmation, which is shown unarmed: the person types DELETE again. The session stays until the new one replaces it.
      if (isFreshSignInRequired(e)) redirect(303, freshSignInUrl(DELETE_REAUTH_RETURN));
      // portal#3551: an impersonated session's refusal is the rule working, not a fault. The session stays.
      if (isImpersonationReadOnly(e)) {
        return fail(403, { deleteError: impersonationReadOnlySentence(), blockingOrgs: [] as BlockingOrg[] });
      }
      if (extractGqlErrorCode(e) === 'SOLE_ORG_OWNER') {
        return fail(409, {
          deleteError: deleteAccountStrings.errorSoleOrgOwner(),
          blockingOrgs: extractBlockingOrgs(e),
        });
      }
      return fail(500, {
        deleteError: extractGqlError(e, deleteAccountStrings.errorGeneric()),
        blockingOrgs: [] as BlockingOrg[],
      });
    }
    cookies.delete('hadron_token', { path: '/' });
    redirect(303, '/goodbye');
  },
};
