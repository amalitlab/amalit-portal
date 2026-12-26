// #3309 (hadron-server#1734, hrn:node:hadronmemory.com:specs:cor:acl:010:01): a platform ADMIN/OWNER may delete or move a
// memory a person owns, by that role alone, and read or write nothing in it. The server says so in effectiveAccess:
// canDelete true with a PLATFORM_ROLE grant. This reads that answer; it holds no role rule of its own, so the page
// follows the server when the rule moves. The server stays the gate on every act.

export interface PlatformActsMemory {
  class?: string | null;
  organizationId?: string | null;
  /** Memory.userId: the strict owner of a personal or private memory. */
  userId?: string | null;
}

export interface PlatformActsAccess {
  canDelete: boolean;
  grants: { source: string; role: string }[] | null | undefined;
}

/**
 * True when the server reports a PLATFORM_ROLE grant and canDelete on this person-owned memory. It does not claim the role is the
 * only grant (an owner who is also an admin matches too; both may delete or move). The viewer may act on the memory
 * (delete, move) and nothing opens inside it. Never a personal, private, system or App memory, and never an
 * organization's memory, where org roles decide.
 */
export function platformRoleActsOnPersonOwnedMemory(memory: PlatformActsMemory | null | undefined, access: PlatformActsAccess): boolean {
  if (!memory || memory.organizationId || memory.userId) return false;
  if (memory.class === 'personal' || memory.class === 'private' || memory.class === 'system' || memory.class === 'app') return false;
  return access.canDelete === true && !!access.grants?.some((g) => g.source === 'PLATFORM_ROLE');
}
