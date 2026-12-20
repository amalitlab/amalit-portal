// #3414: which ownership-transfer targets the settings page offers this viewer.
//
// The server (hadron-server#7046, hrn:node:hadronmemory.com:specs:cor:acl:010:01 and hrn:node:hadronmemory.com:specs:cor:acl:010:02) refuses a
// platform admin's move that would let the admin in: to themselves, to an
// organization they currently belong to, or to a group memory. The server stays
// the gate; this only keeps the page from suggesting a move it will refuse.

export type TransferOrg = { id: string; members?: { role?: string | null; user?: { id: string } | null }[] | null };

export type TransferViewerInput = {
  viewerId: string | null | undefined;
  platformAdmin: boolean;
  /** Memory.userId: set when a person owns the memory. */
  memoryUserId: string | null | undefined;
  /** The viewer's role in the owning organization, from its member list. */
  owningOrgRole: string | null | undefined;
  /** effectiveAccess { canDelete grants { source } } */
  access: { canDelete: boolean; grants: { source: string }[] } | null | undefined;
};

/**
 * True when the viewer may move this memory in their own right. A platform
 * admin for whom this is false is the viewer the server restricts.
 * effectiveAccess leaves the org role out for a group memory, so the org role
 * comes from the member list, not from the audit.
 */
export function movesInOwnRight(i: TransferViewerInput): boolean {
  if (!i.viewerId) return false;
  if (i.memoryUserId) return i.memoryUserId === i.viewerId;
  if (i.owningOrgRole === 'ADMIN' || i.owningOrgRole === 'OWNER') return true;
  return !!i.access?.canDelete && i.access.grants.some((g) => g.source === 'PRINCIPAL_GRANT');
}

/** The restricted viewer: a platform admin who could not move it without the role. */
export function isRestrictedAdmin(i: TransferViewerInput): boolean {
  return i.platformAdmin && !movesInOwnRight(i);
}

export function isCurrentMember(org: TransferOrg, viewerId: string | null | undefined): boolean {
  return !!viewerId && !!org.members?.some((m) => m.user?.id === viewerId);
}
