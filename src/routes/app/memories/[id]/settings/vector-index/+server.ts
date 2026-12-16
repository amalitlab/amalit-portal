// portal#3372: the memory's index counts alone, for the settings page to refresh after a retry or a scan without
// reloading the memory's graph or the page's forms (an unsaved settings draft survives). It is the loader's own read,
// under the viewer's own token: who may see the counts is the server's call, and a null is its answer for a reader who
// may not. A read that failed answers `unavailable`, never counts.
import { json } from '@sveltejs/kit';
import { readMemoryVectorIndex } from '$lib/server/memory-vector-index';
import type { RequestHandler } from './$types';

const headers = { 'cache-control': 'no-store' };

export const GET: RequestHandler = async ({ params, locals }) => {
  if (!locals.token) return json({ status: 'unavailable' }, { status: 401, headers });
  return json(await readMemoryVectorIndex(locals.token, params.id), { headers });
};
