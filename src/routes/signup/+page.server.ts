import { signInProviders } from '$lib/server/signin-providers';
import { loadAuthEmailForm, sendAuthEmailLink } from '$lib/server/authEmail';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({
  form: await loadAuthEmailForm(),
  providers: await signInProviders(),
});

export const actions: Actions = {
  default: sendAuthEmailLink,
};
