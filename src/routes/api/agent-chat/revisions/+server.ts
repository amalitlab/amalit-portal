import { gqlClient } from '$lib/server/api';
import { extractGqlError } from '$lib/server/gqlError';
import { drainFindNodes } from '$lib/server/paginate';
import { readEditorAgent } from '$lib/server/editor-agent';
import {
  CREATE_REVISION_MUTATION,
  PUBLISH_REVISION_MUTATION,
  RESTORE_REVISION_MUTATION,
  ACQUIRE_EDITOR_LOCK_MUTATION,
  RELEASE_EDITOR_LOCK_MUTATION,
} from '$lib/server/queries';
import type { RequestHandler } from './$types';
import { limitBody, limitRefusal } from '$lib/server/limit-refusal';

/**
 * POST /api/agent-chat/revisions
 *
 * Actions:
 *   save:    { agentId, description? }
 *   publish: { agentId, revisionLoc, versionLabel? }
 *   restore: { agentId, revisionLoc }
 *   lock:    { agentId }
 *   unlock:  { agentId }
 *   list:    { agentId }  (systemMemoryId resolved server-side)
 */
export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.token) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const action = body.action as string;
  const agentId = body.agentId as string;
  if (!agentId) {
    return new Response(JSON.stringify({ error: 'agentId is required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const client = gqlClient(locals.token);

  try {
    if (action === 'save') {
      const result = await client.request<{ createRevision: unknown }>(
        CREATE_REVISION_MUTATION,
        { agentRef: agentId, description: (body.description as string) ?? null },
      );
      return new Response(JSON.stringify(result.createRevision), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'publish') {
      if (!body.revisionLoc) {
        return new Response(JSON.stringify({ error: 'revisionLoc is required' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const result = await client.request<{ publishRevision: unknown }>(
        PUBLISH_REVISION_MUTATION,
        { agentRef: agentId, revisionLoc: body.revisionLoc, versionLabel: (body.versionLabel as string) ?? null },
      );
      return new Response(JSON.stringify(result.publishRevision), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'restore') {
      if (!body.revisionLoc) {
        return new Response(JSON.stringify({ error: 'revisionLoc is required' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const result = await client.request<{ restoreRevision: unknown }>(
        RESTORE_REVISION_MUTATION,
        { agentRef: agentId, revisionLoc: body.revisionLoc },
      );
      return new Response(JSON.stringify(result.restoreRevision), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'lock') {
      const result = await client.request<{ acquireEditorLock: unknown }>(
        ACQUIRE_EDITOR_LOCK_MUTATION,
        { agentRef: agentId },
      );
      return new Response(JSON.stringify(result.acquireEditorLock), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'unlock') {
      await client.request(RELEASE_EDITOR_LOCK_MUTATION, { agentRef: agentId });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (action === 'list') {
      // Resolve the agent's system memory server-side; never trust a client-supplied
      // memory id. 404 (no leak) if the caller can't open the agent or read that
      // memory, so an unreadable memory is never an empty list (portal#3440).
      // Every kind but ok is the same 404 here (portal#3460): this endpoint answers a script, which is told only that there
      // is nothing to list. The editor page (conversations/+page.server.ts) tells a person more: an Agent with no system
      // memory is a 400 ("this Agent has none") and an unreadable one a 403, because the page can say so.
      const read = await readEditorAgent(client, agentId);
      if (read.kind !== 'ok') {
        return new Response(JSON.stringify({ error: 'Agent not found or no longer available' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      // Fetch revision nodes from the agent's system memory. Two ORTHOGONAL default exclusions apply to a
      // findNodes call (hrn:node:hadronmemory.com:specs:cor:api:090:02):
      //   1. memory class — hides class:'system' memories on a broad call; naming the memory in `memoryIds`
      //      overrides it.
      //   2. node type — an UNQUALIFIED call hides nodeType 'system' and 'chat-message'; only naming a
      //      `nodeType` lifts it. Revision nodes ARE nodeType 'system', so without `nodeType` the list came
      //      back empty for a genuinely published Agent (portal#2085).
      // So we scope to the memory AND name the single Decided `nodeType` filter (not the Proposed `nodeTypes`
      // list), and use filter.locPrefix for the `revisions:` prefix. Results are hits[].node.
      const REVISIONS_QUERY = /* GraphQL */ `
        query Revisions($limit: Int, $offset: Int, $memoryIds: [ID!], $nodeType: String) {
          findNodes(filter: { memoryRefs: $memoryIds, nodeType: $nodeType, locPrefix: "revisions:" }, limit: $limit, offset: $offset) {
            hits { node { id loc name description data } }
          }
        }
      `;
      const result = await drainFindNodes<{ node: { id: string; loc: string; name: string; description: string | null; data: unknown } }>(
        client,
        REVISIONS_QUERY,
        { memoryIds: [read.systemMemoryId], nodeType: 'system' },
      );
      const revisions = (result.findNodes?.hits ?? [])
        .map((h) => h.node)
        .filter((n) => n.loc.startsWith('revisions:') && n.loc !== 'revisions')
        .map((n) => {
          const d = (n.data as Record<string, unknown>) ?? {};
          return {
            loc: n.loc,
            label: (d.versionLabel as string) ?? (d.label as string) ?? n.name,
            description: n.description,
            published: d.published === true,
            publishedAt: d.publishedAt ?? null,
            revision: d.revision,
            createdAt: d.createdAt ?? null,
            createdBy: d.createdBy ?? null,
          };
        })
        .sort((a, b) => ((b.revision as number) ?? 0) - ((a.revision as number) ?? 0));
      return new Response(JSON.stringify({ revisions }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: 'Unknown action' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    const limit = limitRefusal(e, { link: false });
    if (limit) {
      return new Response(JSON.stringify(limitBody(limit)), { status: limit.status, headers: { 'Content-Type': 'application/json' } });
    }
    const msg = extractGqlError(e, 'Request failed');
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
