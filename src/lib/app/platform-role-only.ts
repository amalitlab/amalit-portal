// #3309 (hadron-server#1734): on an App a person owns, a platform ADMIN/OWNER manages it by that role and reads no run in it.
// The issue names the run list, and that is all the page hides; the server withholds the rest.
//
// This holds no role rule. It reads the server's answers (ownerUserId, selfJoin, viewerManages): the viewer's claim is
// the role alone when the server says they manage a person's App that they neither own nor belong to. The server's
// managesApp arms for a person's App are the owner, an owner-role member (who reads MEMBER) and the platform role,
// so by elimination the viewer's claim is the role; selfJoin only rules a member out (it reads MEMBER) and is null on the
// record a role-only admin is answered. If the server adds another arm, this hides Runs from that viewer (it fails toward
// hiding); the server stays the gate on every read.

export interface RoleOnlyApp {
  organizationId?: string | null;
  ownerUserId?: string | null;
  selfJoin?: { state: string } | null;
  /** Set by the loader on a metadata-only record (hadron-server#8700). */
  metadataOnly?: boolean;
}

export function appManagedByPlatformRoleOnly(
  app: RoleOnlyApp | null | undefined,
  viewerId: string | null | undefined,
  viewerManages: boolean | null | undefined,
): boolean {
  if (!app || app.organizationId || !app.ownerUserId || !viewerId) return false;
  if (app.ownerUserId === viewerId) return false;
  // A metadata-only record is answered to a platform admin with no other claim and to no one else, so it is the claim itself
  // (selfJoin is withheld on it, hence null here).
  if (app.metadataOnly) return viewerManages === true;
  // Only a member reads MEMBER; a withheld selfJoin (null: what the server answers a role-only admin) is no membership claim.
  if (app.selfJoin?.state === 'MEMBER') return false;
  return viewerManages === true;
}
