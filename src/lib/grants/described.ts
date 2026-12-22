/**
 * portal#3552: a described grant is `act.described` (hadron-server#6406, hrn:node:hadronmemory.com:specs:cor:acl:140:02),
 * one value, `act`: the words of the act. They are user-written text: shown as text only, exactly as stored.
 */
export const DESCRIBED_ACTION = 'act.described';

/** The words of a described grant, or null for any other grant (its own rendering stays), or for values that are not the one string `act`. */
export function describedWords(grant: { action: string; values: unknown }): string | null {
  if (grant.action !== DESCRIBED_ACTION) return null;
  const v = grant.values;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const act = (v as Record<string, unknown>).act;
  return typeof act === 'string' && act.length > 0 ? act : null;
}

/** Whether the grant is a described one, whatever its values hold: unreadable words are still a described grant, never a node-ref one. */
export function isDescribed(grant: { action: string }): boolean {
  return grant.action === DESCRIBED_ACTION;
}
