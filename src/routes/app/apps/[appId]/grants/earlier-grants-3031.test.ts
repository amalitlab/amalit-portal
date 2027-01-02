// hadron-portal#3031 acceptance 3: the AppGrant rows given before the fold are listed under their Agent and revocable
// for the one name the server still has (#3660), and never shown or sent as a Grant (hrn:node:hadronmemory.com:specs:cor:agt:080:24, Proposed).
import { GraphQLError } from "graphql";
import { ClientError } from "graphql-request";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EARLIER_GRANT_NAMES, EARLIER_GRANTS_LIMIT, EARLIER_GRANTS_MAX, earlierGrantsByAgent, type EarlierGrant } from "$lib/grants/earlier";
const request = vi.fn();
vi.mock("$lib/server/api", () => ({ gqlClient: () => ({ request }) }));
vi.mock("$lib/server/signing-capability", () => ({ deploymentOffersSigning: async () => false }));
const app = { id: "app-a", name: "Team", urn: "hrn:app:example.test:team", viewerManages: true, organizationId: "org-a" };
const holder = (id: string, name: string) => ({ id, name, urn: `hrn:agent:example.test:${name.toLowerCase()}` });
const row = (id: string, name: EarlierGrant["name"], agent: string | null, at = "2026-01-01T00:00:00Z"): EarlierGrant => ({
  id, name, grantedAt: at, revokedAt: null,
  worker: { id: `w-${id}`, name: `worker-${id}`, displayName: `worker-${id}`, urn: `hrn:worker:example.test:team:${id}`, agent: agent ? holder(`a-${agent}`, agent) : null },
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
  it("names the served grant as a literal, so dropping it from the production list fails here", () => {
    expect([...EARLIER_GRANT_NAMES].sort()).toEqual(["TICKER_SUBSCRIBE_WORKERS"]);
  });
  it("logs a read that failed outside the server's answer as an error, not like an older server", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    earlierAnswer = () => { throw new TypeError("fetch failed"); };
    expect((await load()).earlier).toBeNull();
    expect(err).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore(); err.mockRestore();
  });
  it("lists every name, live and revoked, through appWorkerGrants with no name or state filter", async () => {
    const items = EARLIER_GRANT_NAMES.map((n, i) => row(`r${i}`, n, "Engineer"));
    earlierAnswer = () => ({ appWorkerGrants: { items, total: 3 } });
    const d = await load();
    expect(d.earlier).toEqual({ items, total: 3 });
    const call = request.mock.calls.find(([q]) => String(q).includes("query AppEarlierGrants"))!;
    expect(call[1]).toEqual({ appRef: app.id, limit: 200, offset: 0 });
    expect(String(call[0])).not.toMatch(/\bstate:|\bname:/);
  });
  it("reads every page by offset, so a row past the first 200 is reachable and revocable", async () => {
    const all = Array.from({ length: 450 }, (_, i) => row(`p${i}`, "TICKER_SUBSCRIBE_WORKERS", "Engineer"));
    request.mockImplementation(async (q: string, vars: Record<string, number>) => {
      if (q.includes("query AppGrantsApp")) return { app };
      if (q.includes("query AppGrantsPage")) return { appGrants: { items: [], total: 0 } };
      if (q.includes("query AppGrantActions")) return { grantActions: { items: [], total: 0 } };
      if (q.includes("query AppEarlierGrants")) return { appWorkerGrants: { items: all.slice(vars.offset, vars.offset + vars.limit), total: all.length } };
      throw Error(`unexpected ${q}`);
    });
    const d = await load();
    expect(d.earlier.items).toHaveLength(450);
    expect(d.earlier.total).toBe(450);
    expect(request.mock.calls.filter(([q]) => String(q).includes("AppEarlierGrants")).map(([, v]) => v.offset)).toEqual([0, 200, 400]);
  });
  it("stops at the row cap and keeps what it read, however large the total says the list is (#3535 D2)", async () => {
    // A total of 10000 would take 50 pages; the read stops once it holds EARLIER_GRANTS_MAX rows, and the page's total
    // still says how many exist, so the section can say it shows part.
    const all = Array.from({ length: 10000 }, (_, i) => row(`m${i}`, "TICKER_SUBSCRIBE_WORKERS", "Engineer"));
    request.mockImplementation(async (q: string, vars: Record<string, number>) => {
      if (q.includes("query AppGrantsApp")) return { app };
      if (q.includes("query AppGrantsPage")) return { appGrants: { items: [], total: 0 } };
      if (q.includes("query AppGrantActions")) return { grantActions: { items: [], total: 0 } };
      if (q.includes("query AppEarlierGrants")) return { appWorkerGrants: { items: all.slice(vars.offset, vars.offset + vars.limit), total: all.length } };
      throw Error(`unexpected ${q}`);
    });
    const d = await load();
    expect(d.earlier.items).toHaveLength(EARLIER_GRANTS_MAX);
    expect(d.earlier.total).toBe(10000);
    const offsets = request.mock.calls.filter(([q]) => String(q).includes("AppEarlierGrants")).map(([, v]) => v.offset);
    expect(offsets).toHaveLength(EARLIER_GRANTS_MAX / EARLIER_GRANTS_LIMIT);
    expect(offsets.at(-1)).toBe(EARLIER_GRANTS_MAX - EARLIER_GRANTS_LIMIT);
  });
  it("drops a row that two pages both return, and still pages by what the server sent", async () => {
    const all = Array.from({ length: 5 }, (_, i) => row(`d${i}`, "TICKER_SUBSCRIBE_WORKERS", "Engineer"));
    const pages = [all.slice(0, 3), [all[2], ...all.slice(3)]];
    let n = 0;
    earlierAnswer = () => ({ appWorkerGrants: { items: pages[n++] ?? [], total: 5 } });
    const d = await load();
    expect(d.earlier.items.map((g: EarlierGrant) => g.id)).toEqual(["d0", "d1", "d2", "d3", "d4"]);
  });
  it("stops on an empty page even when the total says more, and keeps what it read", async () => {
    let n = 0;
    earlierAnswer = () => (n++ === 0 ? { appWorkerGrants: { items: [row("a", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 5 } } : { appWorkerGrants: { items: [], total: 5 } });
    const d = await load();
    expect(d.earlier).toMatchObject({ total: 5 });
    expect(d.earlier.items).toHaveLength(1);
    expect(n).toBe(2);
  });
  it("answers null, not an empty list, when the read fails (an older server, a fault)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    earlierAnswer = () => { throw new ClientError({ status: 400, headers: new Headers(), body: "{}", data: null, errors: [new GraphQLError("Cannot query field", { extensions: { code: "GRAPHQL_VALIDATION_FAILED" } })] }, { query: "q" }); };
    const d = await load();
    expect(d.earlier).toBeNull();
    expect(d.app.id).toBe(app.id);
    // The class and the server's GraphQL code, and nothing else (#3535 D3): the message and variables can carry a ref.
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("[app-grants] earlier grants unavailable: ClientError GRAPHQL_VALIDATION_FAILED");
    warn.mockRestore();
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
    ["a missing worker", { name: "TICKER_SUBSCRIBE_WORKERS" }],
    ["a missing name", { workerRef: "w-1" }],
  ])("refuses %s before any write", async (_l, body) => {
    const r = await revoke(body);
    expect(r.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
  it("is refused for an impersonated session, with no write", async () => {
    const r = await revoke({ workerRef: "w-1", name: "TICKER_SUBSCRIBE_WORKERS" }, true);
    expect(r.status).toBe(403);
    expect(writes()).toHaveLength(0);
  });
  it("answers the server's refusal as a failure that names the operation, without its prose", async () => {
    request.mockImplementation(async (q: string) => {
      if (q.includes("query AppGrantsApp")) return { app };
      throw new ClientError({ status: 400, headers: new Headers(), body: "{}", data: null, errors: [new GraphQLError("<b>secret</b>", { extensions: { code: "FORBIDDEN" } })] }, { query: q });
    });
    const r = await revoke({ workerRef: "w-1", name: "TICKER_SUBSCRIBE_WORKERS" });
    expect(r.status).toBe(400);
    expect(r.data).toMatchObject({ operation: "revokeEarlier" });
    expect(JSON.stringify(r.data)).not.toContain("secret");
  });
});

describe("listed under the Agent that holds them", () => {
  it("groups by Agent A to Z, keeps the server's newest-first order inside a group, and puts a worker with no Agent last", () => {
    const rows = [row("1", "TICKER_SUBSCRIBE_WORKERS", "Zed"), row("2", "TICKER_SUBSCRIBE_WORKERS", null), row("3", "TICKER_SUBSCRIBE_WORKERS", "Ada"), row("4", "TICKER_SUBSCRIBE_WORKERS", "Zed"), row("5", "TICKER_SUBSCRIBE_WORKERS", "Ada")];
    expect(earlierGrantsByAgent(rows).map((g) => g.id)).toEqual(["3", "5", "1", "4", "2"]);
  });
  it("keeps two Agents of one name apart, each with its rows together", () => {
    const a = (id: string, aid: string) => { const g = row(id, "TICKER_SUBSCRIBE_WORKERS", "Same"); g.worker.agent!.id = aid; return g; };
    expect(earlierGrantsByAgent([a("1", "z"), a("2", "y"), a("3", "z"), a("4", "y")]).map((g) => g.id)).toEqual(["2", "4", "1", "3"]);
  });
  it("does not change its input", () => {
    const rows = [row("1", "TICKER_SUBSCRIBE_WORKERS", "Zed"), row("2", "TICKER_SUBSCRIBE_WORKERS", "Ada")];
    earlierGrantsByAgent(rows);
    expect(rows.map((g) => g.id)).toEqual(["1", "2"]);
  });
});
