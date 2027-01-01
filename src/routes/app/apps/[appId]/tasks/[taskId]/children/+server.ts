import { error, isHttpError, json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { canonicalTaskId, loadChildrenPage, loadTasksApp } from '$lib/server/agent-tasks';
import { SUBTASK_SEARCH_MAX } from '$lib/agent-tasks/paging';
import { OPTIONAL_LIST_TIMEOUT_MS, withTimeout } from '$lib/server/with-timeout';
import type { RequestHandler } from './$types';

/**
 * portal#3826: a page of this task's direct children, for the Sub tasks table's search and Previous/Next.
 * `q` is filtered on the server over the whole set; `offset` is a position in that filtered list.
 */
export const GET: RequestHandler = async ({ locals, params, url }) => {
  const rawOffset = url.searchParams.get('offset') ?? '0';
  const offset = Number(rawOffset);
  const text = (url.searchParams.get('q') ?? '').trim();
  if (!/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset) || offset > 2147483647 || text.length > SUBTASK_SEARCH_MAX) error(400, 'Invalid sub task page');
  const headers = { 'cache-control': 'no-store' };
  try {
    const client = gqlClient(locals.token);
    const app = await loadTasksApp(client, params.appId);
    if (!app) error(404, 'App not found');
    const taskId = await canonicalTaskId(client, app.id, params.taskId);
    return json(await withTimeout(loadChildrenPage(client, app.id, taskId, { text, offset }), OPTIONAL_LIST_TIMEOUT_MS, { kind: 'failed' } as const), { headers });
  } catch (e) {
    if (isHttpError(e)) throw e;
    return json({ kind: 'failed' }, { headers });
  }
};
