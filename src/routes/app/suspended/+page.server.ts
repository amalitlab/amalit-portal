import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/**
 * portal#3753: where a form action sends a suspended person (see `SUSPENDED_LANDING` in `$lib/gql-error`).
 * This page has no request of its own: it waits for the app layout, which answers for the credential. While the
 * account is suspended the layout raises the 403 that carries the code and the suspended page shows; once the
 * suspension is lifted a reload of this address goes on to the dashboard, so it never traps anyone.
 */
export const load: PageServerLoad = async ({ parent }) => {
  await parent();
  redirect(303, '/app/dashboard');
};
