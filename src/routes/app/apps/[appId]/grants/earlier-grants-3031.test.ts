// hadron-portal#3031 acceptance 3: the AppGrant rows given before the fold are listed under their Agent and revocable
// for all three names, and never shown or sent as a Grant (hrn:node:hadronmemory.com:specs:cor:agt:080:24, Proposed).
import { GraphQLError } from "graphql";
import { ClientError } from "graphql-request";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EARLIER_GRANT_NAMES, earlierGrantsByAgent, type EarlierGrant } from "$lib/grants/earlier";
const request = vi.fn();
vi.mock("$lib/server/api", () => ({ gqlClient: () => ({ request }) }));
vi.mock("$lib/server/signing-capability", () => ({ deploymentOffersSigning: async () => false }));
const app = { id: "app-a", name: "Team", urn: "hrn:app:example.test:team", viewerManages: true, organizationId: "org-a" };
const holder = (id: string, name: string) => ({ id, name, urn: `hrn:agent:example.test:${name.toLowerCase()}` });
const row = (id: string, name: EarlierGrant["name"], agent: string | null, at = "2026-01-01T00:00:00Z"): EarlierGrant => ({
  id, name, grantedAt: at, revokedAt: null,
  worker: { id: `w-${id}`, name: `worker-${id}`, urn: `hrn:worker:example.test:team:${id}`, agent: agent ? holder(`a-${agent}`, agent) : null },
});
let earlierAnswer: () => unknown;
let manager: boolean;
beforeEach(() => {
  manager = true;
  earlierAnswer = () => ({ appWorkerGrants: { items: [], total: 0 } });
  request.mockReset();
  request.mockImplementation(async (q: string, vars: Record<string, unknown>) => {
    if (q.includes("query AppGrantsApp")) return { app: { ...app, viewerManages: manager } };
    if (q.includes("query AppGrantsPage")) return { appGrants: { items: [], total: 0 } };
    if (q.includes("query AppGrantActions")) return { grantActions: { items: [], total: 0 } };
    if (q.includes("query AppEarlierGrants")) return earlierAnswer();
    if (q.includes("mutation RevokeEarlierAppGrant"))
      return { revokeAppGrant: { id: "g1", name: vars.name, grantedAt: "2026-01-01T00:00:00Z", revokedAt: "2026-02-01T00:00:00Z" } };
    throw Error(`unexpected ${q}`);
  });
});
const event = (body?: Record<string, string>, impersonation = false) => ({
  params: { appId: app.id },
  locals: { token: "synthetic", user: { id: "person-a" }, ...(impersonation ? { impersonation: { id: "x" } } : {}) },
  url: new URL(`http://localhost/app/apps/${app.id}/grants`),
  request: new Request("http://localhost", { method: "POST", body: new URLSearchParams(body) }),
});
const load = async () => (await import("./+page.server")).load(event() as never) as any;
const revoke = async (body: Record<string, string>, impersonation = false) =>
  (await import("./+page.server")).actions.revokeEarlier!(event(body, impersonation) as never) as any;
const writes = () => request.mock.calls.filter(([q]) => String(q).includes("mutation"));

describe("the rows given before the fold, as the grants page reads them (#3031 acceptance 3)", () => {
  it("lists every name, live and revoked, through appWorkerGrants with no name or state filter", async () => {
    const items = EARLIER_GRANT_NAMES.map((n, i) => row(`r${i}`, n, "Engineer"));
    earlierAnswer = () => ({ appWorkerGrants: { items, total: 3 } });
    const d = await load();
    expect(d.earlier).toEqual({ items, total: 3 });
    const call = request.mock.calls.find(([q]) => String(q).includes("query AppEarlierGrants"))!;
    expect(call[1]).toEqual({ appRef: app.id, limit: 200 });
    expect(String(call[0])).not.toMatch(/\bstate:|\bname:/);
  });
  it("answers null, not an empty list, when the read fails (an older server, a fault)", async () => {
    earlierAnswer = () => { throw new ClientError({ status: 400, headers: new Headers(), body: "{}", data: null, errors: [new GraphQLError("Cannot query field", { extensions: { code: "GRAPHQL_VALIDATION_FAILED" } })] }, { query: "q" }); };
    const d = await load();
    expect(d.earlier).toBeNull();
    expect(d.app.id).toBe(app.id);
  });
  it("never reads them for a person who does not manage the App", async () => {
    manager = false;
    await expect(load()).rejects.toMatchObject({ status: 403 });
    expect(request.mock.calls.some(([q]) => String(q).includes("AppEarlierGrants"))).toBe(false);
  });
});

describe("revoking a row given before the fold", () => {
  it.each(EARLIER_GRANT_NAMES)("revokes %s by the worker and the name, and sends nothing to grantApp", async (name) => {
    const r = await revoke({ workerRef: "w-1", name });
    expect(r.earlier).toMatchObject({ name, revokedAt: "2026-02-01T00:00:00Z" });
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toContain("revokeAppGrant(");
    expect(writes()[0][1]).toEqual({ appRef: app.id, workerRef: "w-1", name });
    expect(request.mock.calls.some(([q]) => /\bgrantApp\s*\(/.test(String(q)))).toBe(false);
  });
  it.each([
    ["an unknown name", { workerRef: "w-1", name: "SOMETHING_ELSE" }],
    ["a missing worker", { name: "WORKERS_STAFF" }],
    ["a missing name", { workerRef: "w-1" }],
  ])("refuses %s before any write", async (_l, body) => {
    const r = await revoke(body);
    expect(r.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
  it("is refused for an impersonated session, with no write", async () => {
    const r = await revoke({ workerRef: "w-1", name: "WORKERS_STAFF" }, true);
    expect(r.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });
  it("answers the server's refusal as a failure that names the operation, without its prose", async () => {
    request.mockImplementation(async (q: string) => {
      if (q.includes("query AppGrantsApp")) return { app };
      throw new ClientError({ status: 400, headers: new Headers(), body: "{}", data: null, errors: [new GraphQLError("<b>secret</b>", { extensions: { code: "FORBIDDEN" } })] }, { query: q });
    });
    const r = await revoke({ workerRef: "w-1", name: "APP_MEMBERS" });
    expect(r.status).toBe(400);
    expect(r.data).toMatchObject({ operation: "revokeEarlier" });
    expect(JSON.stringify(r.data)).not.toContain("secret");
  });
});

describe("listed under the Agent that holds them", () => {
  it("groups by Agent A to Z, keeps the server's newest-first order inside a group, and puts a worker with no Agent last", () => {
    const rows = [row("1", "WORKERS_STAFF", "Zed"), row("2", "APP_MEMBERS", null), row("3", "WORKERS_STAFF", "Ada"), row("4", "TICKER_SUBSCRIBE_WORKERS", "Zed"), row("5", "APP_MEMBERS", "Ada")];
    expect(earlierGrantsByAgent(rows).map((g) => g.id)).toEqual(["3", "5", "1", "4", "2"]);
  });
  it("does not change its input", () => {
    const rows = [row("1", "WORKERS_STAFF", "Zed"), row("2", "WORKERS_STAFF", "Ada")];
    earlierGrantsByAgent(rows);
    expect(rows.map((g) => g.id)).toEqual(["1", "2"]);
  });
});
