import type { Grant } from "./types";

/** The term fields `createGrant` was sent: an omitted one means none. */
export type SentTerms = { reason: string; startsAt?: string; expiresAt?: string; maxUses?: number };

const instant = (v: string | null | undefined) => (v ? new Date(v).getTime() : null);
/** Equal instants; two unreadable dates are equal too (NaN is never equal to itself). */
const sameInstant = (a: string | null | undefined, b: string | null | undefined) => {
  const x = instant(a), y = instant(b);
  return x === y || (Number.isNaN(x) && Number.isNaN(y));
};

/**
 * portal#3631, amalit-server#8430: a repeated `createGrant` for the same App, holder, action and values returns the FIRST
 * pending grant, with that grant's terms; the repeat's own dates, use limit and reason are ignored. True when the grant
 * that came back carries terms other than the ones sent, so the person is not shown it as the grant they asked for.
 *
 * Terms are compared, never `createdAt` against the browser's clock
 * (hrn:node:hadronmemory.com:specs:cor:acl:140:01): the two times come from different
 * clocks, so a new grant could read as an old one. Dates are compared as instants, and an omitted term as none. When
 * every term is equal nothing was dropped, so there is nothing to say.
 */
export function repeatedWithOtherTerms(sent: SentTerms, grant: Pick<Grant, "reason" | "startsAt" | "expiresAt" | "maxUses">): boolean {
  return (
    sent.reason !== grant.reason ||
    !sameInstant(sent.startsAt, grant.startsAt) ||
    !sameInstant(sent.expiresAt, grant.expiresAt) ||
    (sent.maxUses ?? null) !== (grant.maxUses ?? null)
  );
}
