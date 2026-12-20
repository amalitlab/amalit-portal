import { orgRoleCanManage, type OrgMember } from '$lib/ai-config-manage';

/**
 * portal#3448: does the viewer manage this Agent in their OWN right: as an ADMIN or OWNER of the
 * organization that owns it, or as the person who owns it. A platform admin by that role alone does
 * not (hrn:node:hadronmemory.com:specs:cor:dmo:050:13, QPF answer A): the server refuses them the
 * base and index pickers, bundling, and cloning an Agent that is not PUBLIC.
 *
 * `effectiveAccess.canManage` cannot answer it, because it reports a platform admin as a manager of
 * every Agent. The server stays the authority; this only stops the portal offering what it refuses.
 * Anything unknown (no viewer, no member list, no owner) is no, never a yes.
 */
export function managesInOwnRight(input: {
  organizationId: string | null | undefined;
  ownerUserId?: string | null;
  orgMembers?: readonly OrgMember[] | null;
  userId: string | null | undefined;
}): boolean {
  if (!input.userId) return false;
  if (input.organizationId) return orgRoleCanManage(input.orgMembers, input.userId);
  return !!input.ownerUserId && input.ownerUserId === input.userId;
}
