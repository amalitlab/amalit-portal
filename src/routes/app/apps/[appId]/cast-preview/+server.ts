// portal#3308 — what the cast would do with the name typed, before it is cast.
//
// The cast is permanent: the name is stored exactly as typed and never changes.
// The server's `castWorkerPreview` says the name the cast would take and, since
// hadron-server#1620, warns when it is all lower or all upper case. The dialog
// asks HERE as the person types.
//
// The preview carries the cast's own team choice (the server
// refuses it without the choice; the cast sends no instruction, so neither does the preview), built by the same function as the cast
// (`castRequestVariables`). A request the cast would refuse itself (no agent, no
// name, a head chosen but not picked, no reporting choice) is not asked.
//
// The degrade contract is the roster endpoint's: this feeds a background fetch
// that must never stop the cast, so a refused, hung or failing preview answers
// `{ kind: 'failed' }` with status 200 and NO server text, and the dialog shows
// nothing, not a warning it made up. A session-less caller gets the repo's 401.
//
// Access control is the GraphQL query's, with the caller's own token. No
// portal-side gate is re-implemented here.
import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { CAST_WORKER_PREVIEW_QUERY } from '$lib/server/queries';
import { OPTIONAL_LIST_TIMEOUT_MS, withTimeout } from '$lib/server/with-timeout';
import { castRequestVariables } from '../cast-request';
import { castWorkerSchema } from '../schema';
import type { RequestHandler } from './$types';

export type CastPreviewRead = { kind: 'ok'; name: string; nameWarning: string | null } | { kind: 'failed' };

const FAILED: CastPreviewRead = { kind: 'failed' };

export const GET: RequestHandler = async ({ params, locals, url }) => {
  const headers = { 'cache-control': 'private, no-store' };
  if (!locals.token || !locals.user?.id) return json(FAILED, { status: 401, headers });

  // The cast's own validation, so the preview refuses what the cast would.
  const parsed = castWorkerSchema.safeParse({
    agentId: url.searchParams.get('agentId') ?? '',
    name: url.searchParams.get('name') ?? '',
    reporting: url.searchParams.get('reporting') ?? '',
    reportsTo: url.searchParams.get('reportsTo') ?? '',
  });
  if (!parsed.success) return json(FAILED, { headers });

  const read = await withTimeout(
    (async (): Promise<CastPreviewRead> => {
      try {
        const res = await gqlClient(locals.token).request<{ castWorkerPreview: { name: string; nameWarning: string | null } | null }>(
          CAST_WORKER_PREVIEW_QUERY,
          castRequestVariables(params.appId, parsed.data),
        );
        const p = res.castWorkerPreview;
        return p && typeof p.name === 'string' ? { kind: 'ok', name: p.name, nameWarning: p.nameWarning ?? null } : FAILED;
      } catch {
        // Building the variables is inside the try too: nothing here may become a 500.
        return FAILED;
      }
    })(),
    OPTIONAL_LIST_TIMEOUT_MS,
    FAILED,
  );
  return json(read, { headers });
};
