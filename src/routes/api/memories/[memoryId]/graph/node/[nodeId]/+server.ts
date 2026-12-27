import { json } from '@sveltejs/kit';
import { gqlClient } from '$lib/server/api';
import { GRAPH_NODE_DETAIL_QUERY } from '$lib/server/queries';
import { isSealedAbstract } from '$lib/graph/bounded';
import type { RequestHandler } from './$types';

// portal#2697 item 6: details on click. ONE light read of the clicked node (name, abstract, kind; amalit-server#8942), never the set and
// never the heavy node query. An abstract that comes back sealed (`enc:v1:…`, an encrypted memory read without the key) is not sent on:
// the answer says `sealed` and carries no text (hrn:node:hadronmemory.com:specs:cor:sec:040:03).
//
//   200 { found: true, node: { id, name, kind, abstract, sealed } }
//   200 { found: false }      missing, unreadable and deleted answer alike (the server's own null)
//   502 { error }             the read failed: NOT "no such node"
export const GET: RequestHandler = async ({ params, locals }) => {
  if (!locals.token) return json({ error: 'Unauthorized', code: 'UNAUTHENTICATED' }, { status: 401 });
  try {
    const d = await gqlClient(locals.token).request<{ node: { id: string; name: string | null; abstract: string | null; nodeType: string | null } | null }>(
      GRAPH_NODE_DETAIL_QUERY,
      { ref: params.nodeId, memoryRef: params.memoryId },
    );
    if (!d.node) return json({ found: false });
    const sealed = isSealedAbstract(d.node.abstract);
    return json({
      found: true,
      node: { id: d.node.id, name: d.node.name ?? '', kind: d.node.nodeType ?? 'info', abstract: sealed ? null : d.node.abstract ?? null, sealed },
    });
  } catch (err) {
    console.warn('[graph-node] read failed:', err instanceof Error ? err.message : err);
    return json({ error: 'Could not read the node' }, { status: 502 });
  }
};
