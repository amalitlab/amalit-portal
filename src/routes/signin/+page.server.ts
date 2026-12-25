import { signInProviders } from '$lib/server/signin-providers';
import { loadAuthEmailForm, sendAuthEmailLink } from '$lib/server/authEmail';
import { FRESH_SIGN_IN_REASON } from '$lib/fresh-sign-in';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => ({
  form: await loadAuthEmailForm(),
  providers: await signInProviders(),
  // portal#1091: /auth/callback sends a refused session exchange here as
  // `?error=auth`. A fixed boolean, never the query value, so nothing a link
  // carries can put text on this page.
  authFailed: url.searchParams.get('error') === 'auth',
  // portal#3645: the delete-account action sent the person here for a sign-in the server will accept. Also a fixed boolean.
  freshSignIn: url.searchParams.get('reason') === FRESH_SIGN_IN_REASON,
});

export const actions: Actions = {
  default: sendAuthEmailLink,
};
