/**
 * portal#3631 (twin of amalit-cli#4461): amalit-server#8430 makes a repeated createGrant return the FIRST pending grant, with
 * its own dates, count and reason. The portal tells a repeat by terms that differ from what was sent, never by createdAt
 * against the client clock (hrn:node:hadronmemory.com:specs:cor:acl:140:01, the gate's binding condition 1).
 */
import { describe, expect, it } from "vitest";
import { repeatedWithOtherTerms } from "./repeat";
import type { Grant } from "./types";

const grant = (over: Partial<Grant> = {}): Grant =>
  ({
    id: "g1", appId: "a", action: "memory.read", holderKind: "APP", holderId: "a", values: { memory: "m" },
    reason: "Read it", startsAt: null, expiresAt: null, maxUses: null, useCount: 0,
    createdAt: "2026-01-01T00:00:00Z", activatedAt: null, revokedAt: null, holderDepartedAt: null, allows: false, ...over,
  }) as Grant;

describe("repeatedWithOtherTerms", () => {
  it("is false when every term equals what was sent, an omitted term counting as none", () => {
    expect(repeatedWithOtherTerms({ reason: "Read it" }, grant())).toBe(false);
    expect(repeatedWithOtherTerms({ reason: "Read it", maxUses: 3, expiresAt: "2026-06-01T00:00:00.000Z" }, grant({ maxUses: 3, expiresAt: "2026-06-01T00:00:00Z" }))).toBe(false);
  });
  it("compares dates as instants, not strings", () => {
    expect(repeatedWithOtherTerms({ reason: "r", startsAt: "2026-06-01T10:00:00.000Z" }, grant({ reason: "r", startsAt: "2026-06-01T12:00:00+02:00" }))).toBe(false);
    expect(repeatedWithOtherTerms({ reason: "r", startsAt: "2026-06-01T10:00:00.000Z" }, grant({ reason: "r", startsAt: "2026-06-01T10:00:01Z" }))).toBe(true);
  });
  it.each([
    ["a different reason", { reason: "Other" }, {}],
    ["a different expiry", { reason: "Read it", expiresAt: "2026-07-01T00:00:00.000Z" }, { expiresAt: "2026-06-01T00:00:00Z" }],
    ["an expiry the first grant lacks", { reason: "Read it", expiresAt: "2026-07-01T00:00:00.000Z" }, {}],
    ["no expiry where the first grant has one", { reason: "Read it" }, { expiresAt: "2026-06-01T00:00:00Z" }],
    ["a different start", { reason: "Read it", startsAt: "2026-07-01T00:00:00.000Z" }, {}],
    ["a different use limit", { reason: "Read it", maxUses: 5 }, { maxUses: 3 }],
    ["a use limit where the first grant has none", { reason: "Read it", maxUses: 5 }, {}],
  ])("is true for %s", (_n, sent, over) => {
    expect(repeatedWithOtherTerms(sent as never, grant(over as never))).toBe(true);
  });
  it("treats an unreadable date as a date, not as a difference from itself", () => {
    expect(repeatedWithOtherTerms({ reason: "r", startsAt: "not a date" }, grant({ reason: "r", startsAt: "also bad" }))).toBe(false);
    expect(repeatedWithOtherTerms({ reason: "r", startsAt: "2026-06-01T10:00:00.000Z" }, grant({ reason: "r", startsAt: "bad" }))).toBe(true);
  });
  it("does not read createdAt: a grant created 'before' the submission with equal terms is no repeat", () => {
    expect(repeatedWithOtherTerms({ reason: "Read it" }, grant({ createdAt: "1999-01-01T00:00:00Z" }))).toBe(false);
    expect(repeatedWithOtherTerms({ reason: "Read it" }, grant({ createdAt: "2999-01-01T00:00:00Z" }))).toBe(false);
  });
});
