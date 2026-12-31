// #649: the grantee removes their OWN share of a memory ("Leave"). Shared by the two lists that show "Memories shared with
// me": /app/memories (users with no org) and the org Memories page's "Shared with me" tab (Holger, 2026-12-30: My memories
// moved into Memories). Calls deleteMemoryShare with NO granteeRef, so the server targets the caller's own grantee row
// (principal-or-self auth; a grantee can only ever affect their own share). On success the shared list re-loads without
// the row.
import { fail, type RequestEvent } from '@sveltejs/kit';
import { gqlClient } from './api';
import { extractGqlError } from '$lib/gql-error';
import { DELETE_MEMORY_SHARE_MUTATION } from './queries';

export async function leaveShareAction({ request, locals }: Pick<RequestEvent, 'request' | 'locals'>) {
  const data = await request.formData();
  const memoryId = String(data.get('memoryId') ?? '').trim();
  if (!memoryId) return fail(400, { leaveError: 'Missing memory.' });

  // Destructive-action confirmation that survives WITHOUT JavaScript. The enhanced path sets confirm=yes after the native
  // confirm() dialog; a plain (unenhanced) POST arrives without it, so the page renders a server-side confirm step instead
  // of deleting. An `onsubmit` guard wouldn't help here: it's still JS, so a no-JS submit would bypass it entirely.
  if (String(data.get('confirm') ?? '') !== 'yes') {
    return { pendingLeaveId: memoryId };
  }

  try {
    await gqlClient(locals.token).request(DELETE_MEMORY_SHARE_MUTATION, { memoryRef: memoryId });
  } catch (e) {
    return fail(500, {
      leaveError: extractGqlError(e, 'Failed to remove the shared memory. Please try again.'),
    });
  }
  return { leaveSuccess: true };
}
