/**
 * portal#3641 (amalit-server#8528): a grant ended by a deleted App secret carries `secretDeletedAt` and none of the three
 * stamps the portal used to test (activated, revoked, holder departed). It must not read as pending or signable.
 */
import { describe, expect, it } from "vitest";
import { grantMatches, grantPending, grantSignable } from "./approval";
import { selectionOutcome } from "./selection";
import { fixtureGrant } from "../../routes/app/apps/[appId]/grants/grants.fixture";
import type { Grant } from "./types";

const now = Date.parse("2026-12-25T12:00:00Z");
const ended: Grant = { ...fixtureGrant, secretDeletedAt: "2026-12-25T10:00:00Z" } as Grant;
const live: Grant = { ...fixtureGrant, secretDeletedAt: null } as Grant;

describe("a grant ended by a deleted secret", () => {
  it("is not pending and not signable, though no other stamp is set", () => {
    expect(ended.activatedAt).toBeNull();
    expect(ended.revokedAt).toBeNull();
    expect(ended.holderDepartedAt).toBeNull();
    expect(grantPending(ended)).toBe(false);
    expect(grantSignable(ended, now)).toBe(false);
  });
  it("is left out by the pending filter, and kept by the other filters", () => {
    expect(grantMatches(ended, "pending", "u1")).toBe(false);
    expect(grantMatches(ended, "all", "u1")).toBe(true);
    expect(grantMatches({ ...ended, issuerUserId: "u1" }, "mine", "u1")).toBe(true);
  });
  it("counts as ended in a selection outcome, not pending", () => {
    expect(selectionOutcome([ended.id], [ended], now)).toMatchObject({ ended: 1, pending: 0, activated: 0 });
  });
  it("control: the same grant without the stamp is still pending and signable", () => {
    expect(grantPending(live)).toBe(true);
    expect(grantSignable(live, now)).toBe(true);
    expect(grantMatches(live, "pending", "u1")).toBe(true);
    expect(selectionOutcome([live.id], [live], now)).toMatchObject({ ended: 0, pending: 1 });
  });
  it("fails closed: a row that does not carry the field at all is not signable", () => {
    const { secretDeletedAt: _drop, ...bare } = live as Record<string, unknown>;
    expect(grantSignable(bare as unknown as Grant, now)).toBe(false);
  });
});
