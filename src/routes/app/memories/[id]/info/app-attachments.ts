import type { Infer } from 'sveltekit-superforms';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { detachAppAttachmentSchema } from './schema';
import { gqlClient } from '$lib/server/api';
import { extractGqlErrorCode } from '$lib/server/gqlError';
import { t } from '$lib/i18n/t';

// portal#3420 (companion of hadron-server#5276): the memory's own list of the Apps it is attached to, and detach by a
// row's handle (hrn:node:hadronmemory.com:specs:cor:dmo:060:22, hrn:node:hadronmemory.com:specs:cor:api:120:02).
//
// The server decides who gets the list. `Memory.appLinksPage` is null for anyone it is withheld from, and that is a
// different statement from an empty page: null means "not for you", an empty page means "no attachments". Every state
// here keeps the two apart, and a failed read is a third thing that is neither.

/** One attachment of the memory to an App, as the server returns it: one row per attachment, not per App. */
export type AppLinkRow = {
  /** Opaque: shown to nobody, parsed by nobody, stored nowhere. It only travels from a row to its detach form. */
  linkHandle: string;
  /** Whether the attachment counts right now. An inactive one is still an attachment: listed, marked, detachable. */
  active: boolean;
  createdAt: string;
  /** null = an App the viewer may not see (WITHHELD). Such a row names no App and no attacher, and still detaches. */
  app: { id: string; name: string; urn: string } | null;
  attachedByHandle: string | null;
};

export type AppAttachmentsResult =
  | { state: 'withheld' }
  | { state: 'failed' }
  | { state: 'signed-out' }
  | { state: 'ok'; rows: AppLinkRow[]; total: number };

/** The server's own cap on one page (hrn:node:hadronmemory.com:specs:cor:api:120:02). */
const PAGE_LIMIT = 200;
/** A memory attached to more than this many Apps shows the first rows and says "N of M" rather than paging for ever. */
export const MAX_ATTACHMENT_PAGES = 10;

export const MEMORY_APP_LINKS_QUERY = /* GraphQL */ `
  query MemoryAppLinks($ref: ID!, $limit: Int, $offset: Int) {
    memory(ref: $ref) {
      id
      appLinksPage(limit: $limit, offset: $offset) {
        items {
          linkHandle
          active
          createdAt
          attachedByHandle
          app { id name urn }
        }
        total
      }
    }
  }
`;

/**
 * Detach by handle: `appRef` is NOT sent. The handle names the App even when the viewer may not see it, and the server
 * answers a handle that is not this memory's like an unknown App. A handle whose links are already gone is success.
 */
export const DETACH_APP_ATTACHMENT_MUTATION = /* GraphQL */ `
  mutation DetachMemoryFromAppByHandle($memoryRef: ID!, $linkHandle: String!) {
    detachMemoryFromApp(memoryRef: $memoryRef, linkHandle: $linkHandle)
  }
`;

/**
 * One form per memory: the load and the action both derive the id from the route's own param, so a result for memory A can
 * never seed memory B's form after a navigation (hrn:node:hadronmemory.com:hadron-portal:review:superforms-late-result-crosses-entity-navigation).
 */
export const detachAppFormId = (memoryRef: string) => `detachAppAttachment:${memoryRef}`;

type Client = { request: <T>(document: string, variables?: Record<string, unknown>) => Promise<T> };
type LinksResponse = { memory: { appLinksPage: { items: AppLinkRow[]; total: number } | null } | null };

/**
 * Read the attachments, further pages included. A read that throws, or a memory that does not come back, is "failed":
 * it is never turned into "withheld" (which hides the section) or into an empty list (which claims there is nothing).
 */
export async function readAppAttachments(client: Client, memoryRef: string): Promise<AppAttachmentsResult> {
  const rows: AppLinkRow[] = [];
  let total = 0;
  for (let page = 0; page < MAX_ATTACHMENT_PAGES; page++) {
    let data: LinksResponse | undefined;
    try {
      data = await client.request<LinksResponse>(MEMORY_APP_LINKS_QUERY, { ref: memoryRef, limit: PAGE_LIMIT, offset: rows.length });
    } catch (e: unknown) {
      const code = extractGqlErrorCode(e);
      // FORBIDDEN is the server's answer for an App key, a run, a worker session and an impersonated session
      // (hrn:node:hadronmemory.com:specs:cor:api:120:02): the list is not for this caller and a reload never changes that,
      // so it reads as withheld. UNAUTHENTICATED is a sign-in problem, not a load failure.
      if (page === 0 && code === 'FORBIDDEN') return { state: 'withheld' };
      if (page === 0 && code === 'UNAUTHENTICATED') return { state: 'signed-out' };
      // The code only, never the error's text: it may carry the server's own wording or a variable.
      console.error('[memory-app-attachments] read failed', code ?? 'no-code');
      return { state: 'failed' };
    }
    if (!data?.memory) return { state: 'failed' };
    const list = data.memory.appLinksPage;
    if (list == null) return page === 0 ? { state: 'withheld' } : { state: 'failed' };
    // A row that names no App carries no attacher into the page payload, even if the server sent one.
    rows.push(...list.items.map((l) => ({ ...l, attachedByHandle: l.app ? l.attachedByHandle : null })));
    total = list.total;
    // An empty page while the total says more would loop for ever: stop and let "N of M" say the rest.
    if (list.items.length === 0 || rows.length >= total) break;
  }
  return { state: 'ok', rows, total };
}

/**
 * The `detachApp` form action. The memory is the route's, never the form's; the handle is whatever the row carried.
 * The server decides who may detach and answers a link that is already gone with success, so the portal adds no check
 * and speaks only fixed copy, never the server's text.
 */
export async function detachAppAttachment({ request, params, locals }: { request: Request; params: { id: string }; locals: { token?: string | null } }) {
  const form = await superValidate<Infer<typeof detachAppAttachmentSchema, 'zod4'>, App.Superforms.Message>(await request.formData(), zod4(detachAppAttachmentSchema), { id: detachAppFormId(params.id) });
  // The hidden form has no field to show an error in, so a request with no handle says so in the outcome region.
  if (!form.valid) return message(form, { type: 'error', text: t('memory-info.apps.detach-invalid', 'Choose an attachment to remove and try again.') }, { status: 400 });
  try {
    await gqlClient(locals.token).request(DETACH_APP_ATTACHMENT_MUTATION, { memoryRef: params.id, linkHandle: form.data.linkHandle });
    return message(form, { type: 'success', text: t('memory-info.apps.detached', 'Attachment removed. The memory itself is unchanged.') });
  } catch (e: unknown) {
    const code = extractGqlErrorCode(e);
    const refusal = code === 'FORBIDDEN' ? [403, t('memory-info.apps.detach-forbidden', 'You can’t remove this attachment. Only whoever made it, the memory’s owner, whoever manages the App or, for an organization’s memory, an administrator or owner of that organization can.')] as const
      : code === 'UNAUTHENTICATED' ? [401, t('memory-info.apps.sign-in', 'Sign in again to remove an attachment.')] as const
      : code === 'MEMORY_NOT_FOUND' ? [404, t('memory-info.apps.not-found', 'That memory couldn’t be found, or you can’t read it.')] as const
      : [500, t('memory-info.apps.detach-failed', 'Could not remove the attachment. Please try again.')] as const;
    return message(form, { type: 'error', text: refusal[1] }, { status: refusal[0] });
  }
}
