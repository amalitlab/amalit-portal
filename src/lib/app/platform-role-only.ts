// #3309 (hadron-server#1734): on an App a person owns, a platform ADMIN/OWNER manages it by that role and reads no run in
// it (the server withholds the rest of its content; the issue names the run list, and that is all the page hides). This reads the server's answers (ownerUserId, selfJoin, viewerManages) and holds
// no role rule: the viewer's claim is the role alone when the server says they manage a person's App that they
// neither own nor belong to: an owner-role member reads MEMBER; the arms of the server's managesApp for a person's App are the owner, an owner-role member and the platform role. The server stays the gate on every read.

export interface RoleOnlyApp {
  organizationId?: string | null;
  ownerUserId?: string | null;
  selfJoin?: { state: string } | null;
}

export function appManagedByPlatformRoleOnly(
  app: RoleOnlyApp | null | undefined,
  viewerId: string | null | undefined,
  viewerManages: boolean | null | undefined,
): boolean {
  if (!app || app.organizationId || !app.ownerUserId || !viewerId) return false;
  if (app.ownerUserId === viewerId) return false;
  if (!app.selfJoin || app.selfJoin.state === 'MEMBER') return false;
  return viewerManages === true;
}
