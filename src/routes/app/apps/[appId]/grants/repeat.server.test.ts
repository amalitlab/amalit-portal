/**
 * portal#3631: both doors that call createGrant (`create` and `askRead`) say when the grant they got back is an earlier
 * pending one whose terms differ from the form's (amalit-server#8430: a repeat returns the FIRST grant, its terms stand).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureActions } from "./grants.fixture";
const request = vi.fn();
vi.mock("$lib/server/api", () => ({ gqlClient: () => ({ request }) }));
vi.mock("$lib/server/signing-capability", () => ({ deploymentOffersSigning: () => true }));
const app = { id: "app-a", name: "Team", urn: "hrn:app:example.test:team", viewerManages: true, organizationId: "org-a" };
const returned = {
  id: "grant-first", appId: app.id, holderKind: "WORKER", holderId: "worker-a", action: "schedule.create",
  values: { entryNode: "node-a" }, reason: "First reason", allows: false, createdAt: "2026-01-01T00:00:00Z",
  activatedAt: null, revokedAt: null, holderDepartedAt: null, startsAt: null, expiresAt: null, maxUses: null, useCount: 0,
};
let granted: Record<string, unknown>;
beforeEach(() => {
  granted = returned;
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q.includes("query AppGrantsApp")) return { app };
    if (q.includes("query GrantSubjectNode")) return { node: { id: "node-a", name: "n", urn: "hrn:node:example.test:k:n" } };
    if (q.includes("query AppGrantActions")) return { grantActions: { items: fixtureActions, total: fixtureActions.length } };
    if (q.includes("query AppGrantWorkers"))
      return { teamRoster: { workers: [{ worker: { id: "worker-a", name: "Builder", urn: "hrn:worker:example.test:team:builder" } }] } };
    if (q.includes("query AppInstalledAgents")) return { app: { id: app.id, appAgents: [] } };
    if (q.includes("CreateAppGrant")) return { createGrant: granted };
    throw Error(`unexpected ${q}`);
  });
});
const event = (body: Record<string, string>) => ({
  params: { appId: app.id },
  locals: { token: "t", user: { id: "u" } },
  url: new URL(`http://localhost/app/apps/${app.id}/grants`),
  request: new Request("http://localhost", { method: "POST", body: new URLSearchParams(body) }),
});
const act = async (name: "create" | "askRead", body: Record<string, string>) =>
  (await import("./+page.server")).actions[name]!(event(body) as never) as any;
const create = { holder: "WORKER:worker-a", action: "schedule.create", "parameter:entryNode": "node-a", reason: "First reason" };
const ask = { form: "org", reason: "First reason" };

describe("create: an earlier pending grant whose terms differ", () => {
  it("flags a different reason", async () => {
    expect((await act("create", { ...create, reason: "A new reason" })).repeatedWithOtherTerms).toBe(true);
  });
  it("flags a different expiry, start or use limit", async () => {
    expect((await act("create", { ...create, expiresAt: "2026-12-01T00:00" })).repeatedWithOtherTerms).toBe(true);
    expect((await act("create", { ...create, startsAt: "2026-12-01T00:00" })).repeatedWithOtherTerms).toBe(true);
    expect((await act("create", { ...create, maxUses: "4" })).repeatedWithOtherTerms).toBe(true);
  });
  it("does not flag a grant that carries exactly the terms sent, whatever its createdAt says", async () => {
    // The returned grant was created long before the submission; that alone must not read as a repeat.
    const r = await act("create", create);
    expect(r.grant.id).toBe("grant-first");
    expect(r.repeatedWithOtherTerms).toBe(false);
  });
  it("does not flag when the returned grant's terms match, instants compared as instants", async () => {
    granted = { ...returned, expiresAt: "2026-12-01T02:00:00+02:00" };
    expect((await act("create", { ...create, expiresAt: "2026-12-01T00:00" })).repeatedWithOtherTerms).toBe(false);
  });
});

describe("askRead: the second door", () => {
  beforeEach(() => {
    granted = { ...returned, holderKind: "APP", holderId: app.id, action: "memory.read", values: { memory: "org-a" } };
  });
  it("flags a different reason, expiry or use limit", async () => {
    expect((await act("askRead", { ...ask, reason: "Changed" })).repeatedWithOtherTerms).toBe(true);
    expect((await act("askRead", { ...ask, expiresAt: "2026-12-01T00:00" })).repeatedWithOtherTerms).toBe(true);
    expect((await act("askRead", { ...ask, maxUses: "2" })).repeatedWithOtherTerms).toBe(true);
  });
  it("does not flag equal terms", async () => {
    const r = await act("askRead", ask);
    expect(r.operation).toBe("askRead");
    expect(r.repeatedWithOtherTerms).toBe(false);
  });
});
