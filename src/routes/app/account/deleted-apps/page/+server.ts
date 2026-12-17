import { json, error } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { loadDeletedApps } from '$lib/server/pii-access';
import type { RequestHandler } from './$types';

/** A cursor longer than this is not one of ours. */
const MAX_CURSOR = 512;

/** portal#3415: the next page of the viewer's deleted Apps, for "Show more". The server's gate decides; a failure is a 503. */
export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.token || locals.impersonation) throw error(403, 'Not available');
  const after = url.searchParams.get('after');
  if (after === null || after === '' || after.length > MAX_CURSOR) throw error(400, 'Bad cursor');
  const page = await loadDeletedApps(gqlClient(locals.token), after);
  if (page.kind !== 'ok') throw error(503, 'The next Apps could not be read.');
  return json(page.value);
};
