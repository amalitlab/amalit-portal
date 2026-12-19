/**
 * portal#3491: who is shown the Installation row's "Usable in N Apps" number.
 *
 * `Agent.appCount` is the owning tenant's total of usable installs, and the server answers 0 to anyone else
 * (hrn:node:hadronmemory.com:specs:cor:dmo:050:01, resolver `Agent.appCount`). A viewer outside the tenant would read "0 Apps" above a non-empty
 * Apps list, which is false, so the row is shown only to a viewer the server gives the real number.
 *
 * - An organization's Agent: a member of that organization or a platform admin. The page already knows this:
 *   `organization(ref:)` is gated on exactly that, so a loaded org (`orgLoaded`) means the viewer is one of the two.
 * - A personal Agent: its owner, and not while impersonating (the server answers 0 then). A non-owner can open a
 *   PUBLIC personal Agent, so the page compares the Agent's `ownerUserId` with the signed-in user.
 */
export interface AppCountAudienceInput {
  organizationId: string | null | undefined;
  ownerUserId: string | null | undefined;
  /** `data.org` is non-null: the org read, which is member-or-platform-admin gated, succeeded. */
  orgLoaded: boolean;
  currentUserId: string | null | undefined;
  impersonating: boolean;
}

export function showUsableInstallCount(v: AppCountAudienceInput): boolean {
  if (v.organizationId) return v.orgLoaded;
  return !v.impersonating && !!v.ownerUserId && v.ownerUserId === v.currentUserId;
}
