/**
 * portal#3634 (amalit-server#8434): over the pending-grant cap, createGrant refuses with the typed code GRANT_LIMIT_REACHED
 * (fixed text, no count). Both doors that call it say what to do, in words that name no count and do not say whether the
 * App's queue or the person's own is full (the server's text is deliberately unspecific).
 */
import { GraphQLError } from "graphql";
import { ClientError } from "graphql-request";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureActions } from "./grants.fixture";
import { grantError } from "$lib/grants/types";

const request = vi.fn();
vi.mock("$lib/server/api", () => ({ gqlClient: () => ({ request }) }));
vi.mock("$lib/server/signing-capability", () => ({ deploymentOffersSigning: () => true }));
const app = { id: "app-a", name: "Team", urn: "hrn:app:example.test:team", viewerManages: true, organizationId: "org-a" };
const refused = (code: string) =>
  new ClientError(
    {
      status: 400, headers: new Headers(), data: null,
      body: JSON.stringify({ data: null, errors: [{ message: "private server prose", extensions: { code } }] }),
      errors: [new GraphQLError("private server prose", { extensions: { code } })],
    },
    { query: "mutation CreateAppGrant", variables: {} },
  );
let code: string | null;
beforeEach(() => {
  code = null;
  request.mockReset();
  request.mockImplementation(async (q: string) => {
    if (q.includes("query AppGrantsApp")) return { app };
    if (q.includes("query AppGrantActions")) return { grantActions: { items: fixtureActions, total: fixtureActions.length } };
    if (q.includes("query AppGrantWorkers"))
      return { teamRoster: { workers: [{ worker: { id: "worker-a", name: "Builder", urn: "hrn:worker:example.test:team:builder" } }] } };
    if (q.includes("query AppInstalledAgents")) return { app: { id: app.id, appAgents: [] } };
    if (q.includes("query GrantSubjectNode")) return { node: { id: "node-a", name: "n", urn: "hrn:node:example.test:k:n" } };
    if (q.includes("CreateAppGrant")) throw refused(code!);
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
const create = { holder: "WORKER:worker-a", action: "schedule.create", "parameter:entryNode": "node-a", reason: "Needed" };
const ask = { form: "org", reason: "Needed" };
const SAYS = /Too many grant requests are waiting to be signed\. Withdraw one you no longer need, then try again\./;

describe("GRANT_LIMIT_REACHED", () => {
  it("has its own sentence in the copy table, not the generic one", () => {
    expect(grantError("GRANT_LIMIT_REACHED")).toMatch(SAYS);
    expect(grantError("GRANT_LIMIT_REACHED")).not.toBe(grantError(null));
  });
  it("names no count: no digit, and nothing about whose queue is full", () => {
    const text = grantError("GRANT_LIMIT_REACHED");
    expect(text).not.toMatch(/\d/);
    expect(text.toLowerCase()).not.toMatch(/\b(app|your own|requester|per|limit of|at most|maximum)\b/);
  });
  it("create: the refusal reaches the form's error slot as that sentence", async () => {
    code = "GRANT_LIMIT_REACHED";
    const r = await act("create", create);
    expect(r.status).toBe(400);
    expect(r.data.operation).toBe("create");
    expect(r.data.error).toMatch(SAYS);
    expect(r.data.error).not.toMatch(/\d/);
    expect(JSON.stringify(r)).not.toContain("private server prose");
  });
  it("askRead: the same sentence", async () => {
    code = "GRANT_LIMIT_REACHED";
    const r = await act("askRead", ask);
    expect(r.status).toBe(400);
    expect(r.data.operation).toBe("askRead");
    expect(r.data.error).toMatch(SAYS);
    expect(r.data.error).not.toMatch(/\d/);
  });
  it("control: another refusal keeps its own copy, and an unknown code the generic one", async () => {
    code = "GRANT_TERMS_INVALID";
    expect((await act("create", create)).data.error).toBe("Check the reason, dates and use limit.");
    code = "SOMETHING_ELSE";
    expect((await act("askRead", ask)).data.error).toBe(grantError(null));
  });
});
