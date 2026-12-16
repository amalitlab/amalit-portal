import { json, error } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { loadRecordPage } from '$lib/server/pii-access';
import type { RequestHandler } from './$types';

/** A cursor longer than this is not one of ours. */
const MAX_CURSOR = 512;

/** portal#3335: one older page of the record, for "Show older". The server's gate decides; a refusal is not-found. */
export const GET: RequestHandler = async ({ params, locals, url }) => {
  const after = url.searchParams.get('after');
  if (!after || after.length > MAX_CURSOR) throw error(400, 'Missing cursor');
  const page = await loadRecordPage(gqlClient(locals.token), params.appId, after);
  if (page.kind === 'not-found') throw error(404, 'Not found');
  if (page.kind === 'failed') throw error(503, 'The record could not be read.');
  return json(page.value);
};
