import { error, fail, isHttpError } from '@sveltejs/kit';
import { sameUrn } from '$lib/urn/scheme';
import type { Infer } from 'sveltekit-superforms/adapters';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { gqlClient } from '$lib/server/api';
import { readMemoryShares } from '$lib/server/access-list-pages';
import { extractGqlError, extractGqlErrorCode } from '$lib/gql-error';
import { t } from '$lib/i18n/t';
import {
  MEMORY_SHARES_QUERY,
  CREATE_MEMORY_SHARE_MUTATION,
  UPDATE_MEMORY_SHARE_ROLE_MUTATION,
  UPDATE_MEMORY_SHARE_END_MUTATION,
  REVOKE_MEMORY_SHARE_MUTATION,
} from '$lib/server/queries';
import type { Actions, PageServerLoad } from './$types';
import { createShareSchema, revokeShareSchema, updateShareEndSchema, updateShareRoleSchema } from './schema';

const createShareFormAdapter = zod4(createShareSchema);
const updateShareRoleFormAdapter = zod4(updateShareRoleSchema);
const updateShareEndFormAdapter = zod4(updateShareEndSchema);
const revokeShareFormAdapter = zod4(revokeShareSchema);
type CreateShareForm = Infer<typeof createShareSchema, 'zod4'>;
type UpdateShareRoleForm = Infer<typeof updateShareRoleSchema, 'zod4'>;
type UpdateShareEndForm = Infer<typeof updateShareEndSchema, 'zod4'>;
type RevokeShareForm = Infer<typeof revokeShareSchema, 'zod4'>;

/** One row of `Memory.shares` — the principal's view of a grantee. */
export type MemoryShareRow = {
  role: 'reader' | 'writer';
  createdAt: string;
  updatedAt: string | null;
  /** #3342: when the share ends, or null when it never does. */
  endsAt: string | null;
  /** #3342: `endsAt` has passed. Only the owner reads a share that has ended. */
  ended: boolean;
  grantee: {
    id: string;
    urn: string | null;
    handle: string | null;
    name: string | null;
    email: string | null;
    avatarUrl: string | null;
  };
  grantor: { id: string; urn: string | null; handle: string | null; name: string | null };
};

type ShareMemory = {
  id: string;
  name: string;
  urn: string;
  class: string | null;
  userId: string | null;
  /** `Memory.isEncrypted`: only picks the wording of the not-shareable note; `shareable` stays the signal. */
  isEncrypted: boolean;
  shareable: boolean;
  /** `Memory.canSeeShares` (#2927): the server's answer to "may this caller read the share list?". */
  canSeeShares: boolean;
  shares: MemoryShareRow[];
};

export const load: PageServerLoad = async ({ params, locals }) => {
  // `shares` is principal / org-admin only, so this query is itself the
  // authorization check — a non-owner is REFUSED, not served a trimmed list.
  // Deliberately NOT wrapped in a `.catch(() => …)`: a failure here must not
  // degrade into "this memory is shared with nobody", which is a claim about
  // the world rather than about the request
  // (hrn:node:hadronmemory.com:hadron-portal:review:no-silent-loader-catch).
  const client = gqlClient(locals.token);
  const data = await client.request<{ memory: ShareMemory | null }>(
    MEMORY_SHARES_QUERY,
    { ref: params.id },
  );
  if (!data.memory) throw error(404, 'Memory not found');
  // portal#3741: the roster is read whole through `sharesPage`, 200 a page to the end. A page that fails fails the load, as the
  // list did: never a shorter roster, which would read as "nobody has access".
  const shares = (await readMemoryShares<MemoryShareRow>(client, data.memory.id)) ?? [];

  const [createForm, roleForm, endForm, revokeForm] = await Promise.all([
    superValidate<CreateShareForm>({ granteeRef: '', role: 'reader' }, createShareFormAdapter, { errors: false }),
    superValidate<UpdateShareRoleForm>(updateShareRoleFormAdapter, { errors: false }),
    superValidate<UpdateShareEndForm>(updateShareEndFormAdapter, { errors: false }),
    superValidate<RevokeShareForm>(revokeShareFormAdapter, { errors: false }),
  ]);

  return {
    shareMemory: data.memory,
    // `Memory.shares` is NON-NULL and hadron-server returns `[]` on every
    // unauthorized path — so an empty array here means EITHER "nobody has
    // access" OR "you may not see this", indistinguishably (@codex P1 on #839).
    // The page must not read it as the first: `canSeeShares`/`canEditShares` decide which
    // it is, from facts on the entity, before the list is rendered at all.
    shares,
    createForm,
    roleForm,
    endForm,
    revokeForm,
  };
};

// @copilot on #839: `[id]` is a REF — the loader passes it to `memory(ref:)`,
// which accepts an id OR a URN. `createMemoryShare` / `updateMemoryShareRole`
// take `memoryRef` (hadron-server#4137 renamed it from `memoryId`), which accepts
// an id or a URN too, so the URN would now resolve server-side. The page still
// sends the canonical id, which is a valid ref, so an unknown memory stays a 404
// here instead of an indistinguishable FORBIDDEN ("no such memory" and "not the
// principal" are deliberately indistinguishable on the server).
//
// Resolving through the same query the page already ran gives the canonical id
// and costs no extra round trip.
async function loadShareMemory(token: string | null | undefined, ref: string, opts: { withShares?: boolean } = {}): Promise<ShareMemory> {
  const client = gqlClient(token);
  const data = await client.request<{ memory: ShareMemory | null }>(
    MEMORY_SHARES_QUERY,
    { ref },
  );
  if (!data.memory) throw error(404, 'Memory not found');
  // portal#3741: only the one action that looks a share up reads the roster, whole, through `sharesPage`.
  if (opts.withShares) return { ...data.memory, shares: (await readMemoryShares<MemoryShareRow>(client, data.memory.id)) ?? [] };
  return data.memory;
}

// Now optional (#4137: `memoryRef` takes the URN itself); kept so a non-reader gets the portal's 404 first.
async function resolveMemoryId(token: string | null | undefined, ref: string): Promise<string> {
  return (await loadShareMemory(token, ref)).id;
}

export const actions: Actions = {
  createShare: async ({ request, params, locals }) => {
    const form = await superValidate<CreateShareForm>(await request.formData(), createShareFormAdapter);
    if (!form.valid) return fail(400, { form });
    try {
      await gqlClient(locals.token).request(CREATE_MEMORY_SHARE_MUTATION, {
        memoryRef: await resolveMemoryId(locals.token, params.id),
        granteeRef: form.data.granteeRef,
        role: form.data.role,
        // Omitted, not null, when none was given: a new share never ends, and null would mean "clear".
        ...(form.data.endsAt ? { endsAt: form.data.endsAt } : {}),
      });
      return { form, sharedWith: form.data.granteeRef, grantedRole: form.data.role };
    } catch (e: unknown) {
      // The server's verdict, verbatim — it is the authority on why a share was
      // refused (wrong class, unknown grantee, not the principal), and inventing
      // a reason here is what hrn:node:hadronmemory.com:hadron-portal:review:diagnostic-message-must-not-guarantee
      // forbids. The fallback names the operation, not a cause.
      return message(form, { type: 'error', text: extractGqlError(e, 'Could not share this memory', ["BAD_USER_INPUT"]) }, { status: 500 });
    }
  },

  updateShareRole: async ({ request, params, locals }) => {
    const form = await superValidate<UpdateShareRoleForm>(await request.formData(), updateShareRoleFormAdapter);
    if (!form.valid) return fail(400, { form });
    try {
      await gqlClient(locals.token).request(UPDATE_MEMORY_SHARE_ROLE_MUTATION, {
        memoryRef: await resolveMemoryId(locals.token, params.id),
        granteeRef: form.data.granteeRef,
        role: form.data.role,
      });
      return { form, roleChangedFor: form.data.granteeRef, grantedRole: form.data.role };
    } catch (e: unknown) {
      return message(form, { type: 'error', text: extractGqlError(e, 'Could not change that role', ["BAD_USER_INPUT"]) }, { status: 500 });
    }
  },

  // #3342: set, renew or clear when a share ends. The schema takes a time, or `clear=true` (which wins), and never neither,
  // so `endsAt: null` below is only ever reached from the Clear button.
  //
  // `updateMemoryShareRole` requires a role and writes it, so the role is the share's CURRENT one, read from the memory
  // loaded here, never one the form carried since it was opened: a role changed in another tab is not reverted by saving
  // an end time (#3459, hrn:node:hadronmemory.com:specs:cor:dmo:060:08). The read and the write are two calls, so a role changed
  // inside that one round trip can still be overwritten; closing it needs the server to take `endsAt` without a role.
  updateShareEnd: async ({ request, params, locals }) => {
    const form = await superValidate<UpdateShareEndForm>(await request.formData(), updateShareEndFormAdapter);
    if (!form.valid) return fail(400, { form });
    try {
      const memory = await loadShareMemory(locals.token, params.id, { withShares: true });
      const current = (memory.shares ?? []).find((s) => s.grantee.id === form.data.granteeRef || sameUrn(s.grantee.urn, form.data.granteeRef));
      if (!current) {
        // Gone since the page was loaded (revoked elsewhere): nothing is written, and no role is guessed.
        return message(form, { type: 'error', text: t('memory-share.end.gone', 'That person no longer has a share on this memory. Reload the page.') }, { status: 404 });
      }
      await gqlClient(locals.token).request(UPDATE_MEMORY_SHARE_END_MUTATION, {
        memoryRef: memory.id,
        granteeRef: form.data.granteeRef,
        role: current.role,
        endsAt: form.data.clear === 'true' ? null : form.data.endsAt,
      });
      return { form, endChangedFor: form.data.granteeRef };
    } catch (e: unknown) {
      // The portal's own 404 for a missing memory is not a failure to change the end time.
      if (isHttpError(e)) throw e;
      // A past time is the server's BAD_USER_INPUT, a caller error: 400 with its message, decided on the code and not
      // on the wording. Any other failure stays 500 (#3459, hrn:node:hadronmemory.com:specs:cor:dmo:060:08).
      const status = extractGqlErrorCode(e) === 'BAD_USER_INPUT' ? 400 : 500;
      return message(form, { type: 'error', text: extractGqlError(e, 'Could not change that end time', ["BAD_USER_INPUT"]) }, { status });
    }
  },

  revokeShare: async ({ request, params, locals }) => {
    const form = await superValidate<RevokeShareForm>(await request.formData(), revokeShareFormAdapter);
    // A blank granteeRef is rejected by the schema BEFORE it reaches the
    // mutation. That is not tidiness: `deleteMemoryShare` with no granteeRef is
    // the caller's own "leave" path, so a dropped ref would delete a different
    // row and report success. See the schema's note.
    if (!form.valid) return fail(400, { form });
    try {
      await gqlClient(locals.token).request(REVOKE_MEMORY_SHARE_MUTATION, {
        // `deleteMemoryShare` takes a REF (#785) and would accept the URN, but
        // it is resolved the same way as its siblings so all three address the
        // memory identically — a surface where two of three accept a URN is
        // the kind of asymmetry that gets discovered as a bug report.
        memoryRef: await resolveMemoryId(locals.token, params.id),
        granteeRef: form.data.granteeRef,
      });
      return { form, revokedFrom: form.data.granteeRef };
    } catch (e: unknown) {
      return message(form, { type: 'error', text: extractGqlError(e, 'Could not revoke that share', ["BAD_USER_INPUT"]) }, { status: 500 });
    }
  },
};
