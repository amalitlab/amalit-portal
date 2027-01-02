import { passkeyConfirmation } from '$lib/passkey-confirmation';
import { passkeyRegisterUrl } from '$lib/passkey-register-url';
import { impersonationReadOnlySentence, isImpersonationReadOnly } from '$lib/impersonation-read-only';
import { fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { gqlClient } from '$lib/server/api';
import { deploymentCapabilities } from '$lib/server/signing-capability';
import { signInSource } from '$lib/server/sign-in-source';
import { stopRemoval } from '$lib/server/sign-in-removals';
import { PROVIDER_PARAM, RESULT_PARAM, providerFrom, resultFrom } from '$lib/sign-ins/providers';
import { accountProfileStrings } from '$lib/i18n/account-profile-strings';
import { nameTakenStrings } from '$lib/i18n/name-taken-strings';
import { DELETE_CONFIRMATION_TOKEN, deleteAccountStrings } from '$lib/i18n/delete-account-strings';
import { extractGqlError, extractGqlErrorCode, isOnlyGqlErrorCode } from '$lib/gql-error';
import { freshSignInUrl, isFreshSignInRequired } from '$lib/fresh-sign-in';
import { extractBlockingOrgs, type BlockingOrg } from '$lib/blocking-orgs';
import { DELETE_USER_MUTATION, ME_QUERY, UPDATE_MY_PROFILE_MUTATION } from '$lib/server/queries';
import type { UserSummary } from '$lib/types';
import type { Actions, PageServerLoad } from './$types';
import { accountProfileSchema } from './schema';

/** Where a fresh sign-in returns for account deletion: the page, with the confirmation open (portal#3645). */
const DELETE_REAUTH_RETURN = '/app/account?reauth=delete';

export type { BlockingOrg };

const accountProfileFormAdapter = zod4(accountProfileSchema);

function profileFormDefaults(user: UserSummary) {
  return {
    name: user.name ?? '',
    handle: user.handle ?? user.githubUsername ?? '',
    email: user.email ?? '',
  };
}

export const load: PageServerLoad = async ({ locals, url, parent }) => {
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
    // own it. `passkeyRegisterUrl` builds the address, including the one-separator join.
    (caps) => caps.has('passkey-registration')
      ? passkeyRegisterUrl('account')
      : null,
  );
  // portal#3700: the person's own sign-in providers. A failed read shows no section (and says so in the log) instead of blanking the
  // page; the section is simply absent while the server does not serve it.
  const signIns = await Promise.resolve().then(() => signInSource().read(locals.token ?? null)).catch((e: unknown) => {
    console.error('[account] sign-in providers read failed — the section is not shown:', e);
    return null;
  });
  // portal#3645: back from the fresh sign-in the delete action asked for. A fixed boolean, never the query value.
  // A server page sends its result back as a code from a closed set; nothing else reaches the page, and the list is re-read here anyway.
  // portal#3752: this load swallows its own refused reads (`me` and the sign-in list fall back), so for a suspended person it reaches
  // its return with the streamed answer above. Awaiting the layout here re-throws the layout's 403 first, so the page answers 403 like
  // every other /app page instead of 200. The layout is awaited by the render anyway: no extra request, no wait the page did not have.
  await parent();
  return { user, form, passkeysUrl, signIns, signInResult: resultFrom(url?.searchParams.get(RESULT_PARAM) ?? null), signInProvider: providerFrom(url?.searchParams.get(PROVIDER_PARAM) ?? null), reauthDelete: url?.searchParams.get('reauth') === 'delete' };
};

export const actions: Actions = {
  /**
   * portal#3833 (amalit-server#9907): stop a pending removal of one of the person's own sign-ins. Posted by the notice on every page
   * and by the settings list, through kit's own form path (its origin check is the CSRF protection). The answer is a closed set the
   * notice words itself; a missing id names nothing. A stop only keeps access, so it asks for no confirmation and no fresh sign-in.
   * An impersonated session never reaches the server from here: it is refused before the call (the server refuses it as well).
   */
  stopSignInRemoval: async ({ request, locals }) => {
    const id = String((await request.formData()).get('requestId') ?? '').trim();
    if (!id) return { signInRemovalStop: { id: '', kind: 'not-found' as const } };
    if (locals.impersonation) return { signInRemovalStop: { id, kind: 'refused' as const } };
    return { signInRemovalStop: await stopRemoval(locals.token, id) };
  },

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
    // portal#3791 (amalit-server#9754): PASSKEY_STATE_CHANGED means a passkey that stopped the deletion was revoked again before the
    // person could be asked for it. Nothing was deleted or staged, so the same call is judged afresh: it is sent once more, and only
    // for this code. A destructive call is never re-sent for any other refusal, and never after a success.
    const refuse = (e: unknown) => {
      // portal#3312: where the server asks for a passkey the account is NOT deleted in the call. Keep the session and
      // the page: the deletion happens on the server's confirmation page, and only then is this session gone.
      const deleteConfirmation = passkeyConfirmation(e);
      if (deleteConfirmation) return { deleteConfirmation };
      // portal#3645: the sign-in is older than the server's window, so nothing was deleted. Sign in again and come back to
      // the confirmation, which is shown unarmed: the person types DELETE again. The session stays until the new one replaces it.
      if (isFreshSignInRequired(e)) redirect(303, freshSignInUrl(DELETE_REAUTH_RETURN, 'delete-account'));
      // portal#3551: an impersonated session's refusal is the rule working, not a fault. The session stays.
      if (isImpersonationReadOnly(e)) {
        return fail(403, { deleteError: impersonationReadOnlySentence(), blockingOrgs: [] as BlockingOrg[] });
      }
      if (extractGqlErrorCode(e) === 'SOLE_ORG_OWNER') {
        const blockingOrgs = extractBlockingOrgs(e);
        return fail(409, {
          deleteError: blockingOrgs.length ? deleteAccountStrings.errorSoleOrgOwner() : deleteAccountStrings.errorSoleOrgOwnerNoList(),
          blockingOrgs,
        });
      }
      return fail(500, {
        deleteError: extractGqlError(e, deleteAccountStrings.errorGeneric()),
        blockingOrgs: [] as BlockingOrg[],
      });
    };
    const token = locals.token;
    try {
      await gqlClient(token).request(DELETE_USER_MUTATION);
    } catch (e: unknown) {
      // portal#3795: only when the code is the whole answer (one error, no data), the same rule as the CLI's (amalit-cli#4749).
      if (!isOnlyGqlErrorCode(e, 'PASSKEY_STATE_CHANGED')) return refuse(e);
      try {
        await gqlClient(token).request(DELETE_USER_MUTATION);
      } catch (again: unknown) {
        if (isOnlyGqlErrorCode(again, 'PASSKEY_STATE_CHANGED')) {
          return fail(409, { deleteError: deleteAccountStrings.errorPasskeysChanged(), blockingOrgs: [] as BlockingOrg[] });
        }
        return refuse(again);
      }
    }
    cookies.delete('hadron_token', { path: '/' });
    redirect(303, '/goodbye');
  },
};
