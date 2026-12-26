// #3309 (hadron-server#1734): on an App a person owns, a platform ADMIN/OWNER manages it by that role and reads nothing in
// it (no run, no chat, no content). This reads the server's answers (ownerUserId, selfJoin, viewerManages) and holds
// no role rule: the viewer's claim is the role alone when the server says they manage a person's App that they
// neither own nor belong to. The server stays the gate on every read.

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
