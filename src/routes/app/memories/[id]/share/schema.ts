import { z } from 'zod';

// #668 — the principal's share controls. Three actions on one page, so each
// carries a `_kind` discriminator the way every other multi-form route here
// does; a defaulted literal accepts an omitted hidden input while still
// rejecting one from the wrong form.

/** reader | writer — the server's `MemoryShareRole`. */
export const MEMORY_SHARE_ROLES = ['reader', 'writer'] as const;
const roleField = z.enum(MEMORY_SHARE_ROLES);

// `granteeRef` is REQUIRED and non-empty on every one of these, and that is
// load-bearing rather than tidy validation.
//
// `deleteMemoryShare` is one server mutation serving two authorization paths,
// told apart ONLY by whether granteeRef is present: omit it and the server
// targets the CALLER's own grantee row instead. So a blank ref arriving from
// this page must be refused HERE, before it becomes a well-formed request to
// delete the wrong row. `an-empty-flag-is-not-an-absent-flag`, with a worse
// failure than usual because the empty case still succeeds.
const granteeRef = z.string().trim().min(1, 'Choose someone to share with.');

// #3342 — the end time is an instant WITH an offset (the browser converts what the owner typed before it is
// submitted). A value without one is refused here, never read in the server's zone. A blank means "no end time
// given", which on create is "never ends" and on an update is an error, never a clear.
const instant = z.iso.datetime({ offset: true, message: 'Enter the end time as a date and time.' });
const optionalInstant = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), instant.optional());

export const createShareSchema = z.object({
  _kind: z.literal('createShare').default('createShare'),
  granteeRef,
  role: roleField.default('reader'),
  endsAt: optionalInstant,
});

export const updateShareRoleSchema = z.object({
  _kind: z.literal('updateShareRole').default('updateShareRole'),
  granteeRef,
  role: roleField,
});

// Set, renew or clear the end time of one share. Exactly one of a time or an explicit `clear`: the access limit
// must never be lifted by an empty field, so "no time" is an error and only the Clear button's `clear=true` clears.
// `role` is the row's current role, because `updateMemoryShareRole` requires one.
export const updateShareEndSchema = z
  .object({
    _kind: z.literal('updateShareEnd').default('updateShareEnd'),
    granteeRef,
    role: roleField,
    endsAt: optionalInstant,
    clear: z.literal('true').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.clear === 'true' && v.endsAt !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Choose a new end time, or clear it, not both.' });
    } else if (v.clear !== 'true' && v.endsAt === undefined) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Choose an end time, or use Clear.' });
    }
  });

export const revokeShareSchema = z.object({
  _kind: z.literal('revokeShare').default('revokeShare'),
  granteeRef,
});

export type CreateShareSchema = typeof createShareSchema;
export type UpdateShareRoleSchema = typeof updateShareRoleSchema;
export type UpdateShareEndSchema = typeof updateShareEndSchema;
export type RevokeShareSchema = typeof revokeShareSchema;
