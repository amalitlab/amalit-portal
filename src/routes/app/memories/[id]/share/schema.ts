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

// The text the owner typed. The page writes `endsAt` from it as they type; if something was typed but no instant came of
// it (a half-filled field, a time that does not exist, a submit before the page loaded), the share would silently never
// end. So typed text with no instant is refused, never read as "no end time" (LOCAL, #3446).
const typedEnd = z.string().optional();
const refuseUnreadableEnd = (v: { endsAt?: string; endsAtLocal?: string }, ctx: z.RefinementCtx) => {
  if (v.endsAt === undefined && (v.endsAtLocal ?? '').trim() !== '') {
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Enter a complete date and time, or empty the field.' });
  }
};

export const createShareSchema = z
  .object({
    _kind: z.literal('createShare').default('createShare'),
    granteeRef,
    role: roleField.default('reader'),
    endsAt: optionalInstant,
    endsAtLocal: typedEnd,
  })
  .superRefine(refuseUnreadableEnd);

export const updateShareRoleSchema = z.object({
  _kind: z.literal('updateShareRole').default('updateShareRole'),
  granteeRef,
  role: roleField,
});

// Set, renew or clear the end time of one share. A time, or an explicit `clear=true`, and never neither: the access limit
// must not be lifted by an empty field, so "no time" is an error and only the Clear button's `clear=true` clears.
// When both arrive, the explicit `clear` wins: the form is seeded with the share's current end time, so an untouched form
// pressed on Clear posts both (BLIND, #3446), and `clear` is the one only a press of that button sends.
// It takes no role: `updateMemoryShareRole` requires one, and the server action reads the share's current role itself (#3459).
export const updateShareEndSchema = z
  .object({
    _kind: z.literal('updateShareEnd').default('updateShareEnd'),
    granteeRef,
    endsAt: optionalInstant,
    endsAtLocal: typedEnd,
    clear: z.literal('true').optional(),
  })
  .superRefine((v, ctx) => {
    if (v.clear === 'true') return;
    if (v.endsAt === undefined) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: (v.endsAtLocal ?? '').trim() !== '' ? 'Enter a complete date and time.' : 'Choose an end time, or use Clear.' });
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
