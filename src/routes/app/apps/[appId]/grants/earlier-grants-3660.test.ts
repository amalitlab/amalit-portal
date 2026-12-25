// hadron-portal#3660: the Earlier grants flow sends only AppGrantName values the served server has. The server's closed list is
// `ticker.subscribe-workers` alone (hadron-server#8300; hrn:node:hadronmemory.com:specs:cor:acl:140:13 and :02): `workers.staff` and `app.members` are signed
// Grant actions now, and a name outside the enum is a validation error on the whole request, not a refusal of one row.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EARLIER_GRANT_LABEL, EARLIER_GRANT_NAMES, isEarlierGrantName } from "$lib/grants/earlier";
const request = vi.fn();
vi.mock("$lib/server/api", () => ({ gqlClient: () => ({ request }) }));
vi.mock("$lib/server/signing-capability", () => ({ deploymentOffersSigning: async () => false }));

/** The values of `enum AppGrantName` in the schema the portal is generated against (schema/schema.graphql). */
function schemaAppGrantNames(): string[] {
  const sdl = readFileSync(new URL("../../../../../../schema/schema.graphql", import.meta.url), "utf8");
  const body = /\benum AppGrantName\s*\{([\s\S]*?)\n\}/.exec(sdl)?.[1];
  if (body === undefined) throw new Error("enum AppGrantName is not in schema/schema.graphql");
  return body
    .replace(/"""[\s\S]*?"""/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^[A-Z_]+$/.test(l));
}

const app = { id: "app-a", name: "Team", urn: "hrn:app:example.test:team", viewerManages: true, organizationId: "org-a" };
beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (q: string, vars: Record<string, unknown>) => {
    if (q.includes("query AppGrantsApp")) return { app };
    if (q.includes("mutation RevokeEarlierAppGrant")) return { revokeAppGrant: { id: "g1", name: vars.name, grantedAt: "2026-01-01T00:00:00Z", revokedAt: "2026-02-01T00:00:00Z" } };
    throw Error(`unexpected ${q}`);
  });
});
const revoke = async (body: Record<string, string>) => {
  const event = {
    params: { appId: app.id },
    locals: { token: "synthetic", user: { id: "person-a" } },
    url: new URL(`http://localhost/app/apps/${app.id}/grants`),
    request: new Request("http://localhost", { method: "POST", body: new URLSearchParams(body) }),
  };
  return (await import("./+page.server")).actions.revokeEarlier!(event as never) as any;
};
const writes = () => request.mock.calls.filter(([q]) => String(q).includes("mutation"));

describe("every AppGrantName the Earlier grants flow can send is in the served schema (#3660)", () => {
  it("reads the enum from the schema (a guard against the parser finding nothing)", () => {
    expect(schemaAppGrantNames()).toContain("TICKER_SUBSCRIBE_WORKERS");
  });
  it("the portal's list of names is inside the enum", () => {
    expect(EARLIER_GRANT_NAMES.filter((n) => !schemaAppGrantNames().includes(n))).toEqual([]);
  });
  it("every name the portal labels is inside the enum", () => {
    expect(Object.keys(EARLIER_GRANT_LABEL).filter((n) => !schemaAppGrantNames().includes(n))).toEqual([]);
  });
  it.each(["WORKERS_STAFF", "APP_MEMBERS"])("refuses %s, which the server no longer has, before any write", async (name) => {
    expect(isEarlierGrantName(name)).toBe(false);
    const r = await revoke({ workerRef: "w-1", name });
    expect(r.status).toBe(400);
    expect(writes()).toHaveLength(0);
  });
  it("sends exactly the names it accepts, each one in the enum", async () => {
    for (const name of schemaAppGrantNames()) {
      request.mockClear();
      await revoke({ workerRef: "w-1", name });
      expect(writes().map(([, v]) => (v as { name: string }).name)).toEqual([name]);
    }
  });
});
