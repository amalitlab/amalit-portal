import { describe, expect, it } from "vitest";
import { render } from "svelte/server";
import GrantRecord from "./GrantRecord.svelte";
import { fixtureGrant } from "./grants.fixture";

// hadron-portal#3031: the rules split by holder and by action
// (hrn:node:hadronmemory.com:specs:cor:acl:140:04, :06, :08).
const row = (changes: object) =>
  render(GrantRecord, {
    props: { grant: { ...fixtureGrant, ...changes } } as never,
  }).body;

const reach = "Reaches this Agent's live workers in the App, never its headless runs.";
const signer =
  "Allows nothing while the person who signed it does not manage the App, and nothing ever again if their account is erased.";
const signed = { activatedAt: "2026-11-12T11:00:00Z", allows: true };
const agent = { holderKind: "AGENT", holderId: "agent-example" };

describe("an Agent's workers.staff or app.members grant states its reach and its signer's effect", () => {
  it.each(["workers.staff", "app.members"])(
    "shows both sentences on a signed Agent %s grant",
    (action) => {
      const html = row({ ...agent, action, ...signed });
      expect(html).toContain(reach);
      expect(html).toContain(signer);
    },
  );
  it("shows the reach but not the signer sentence while the grant is pending: nobody has signed it", () => {
    const html = row({ ...agent, action: "app.members" });
    expect(html).toContain(reach);
    expect(html).not.toContain(signer);
  });
  it("shows neither sentence on a revoked grant", () => {
    const html = row({ ...agent, action: "app.members", ...signed, revokedAt: "2026-11-13T00:00:00Z" });
    expect(html).not.toContain(reach);
    expect(html).not.toContain(signer);
  });
  it.each(["schedule.create", "webhook.create"])(
    "shows neither sentence on an Agent's %s grant: it stays active when its issuer is erased",
    (action) => {
      const html = row({ ...agent, action, ...signed });
      expect(html).not.toContain(reach);
      expect(html).not.toContain(signer);
    },
  );
  it.each(["workers.staff", "app.members"])(
    "shows neither sentence on a worker's %s grant",
    (action) => {
      const html = row({ holderKind: "WORKER", holderId: "worker-example", action, ...signed });
      expect(html).not.toContain(reach);
      expect(html).not.toContain(signer);
    },
  );
  it("shows neither sentence on an App-held grant", () => {
    const html = row({ holderKind: "APP", holderId: "app-example", action: "app.members", ...signed });
    expect(html).not.toContain(reach);
    expect(html).not.toContain(signer);
  });
  it("never says the statement stops", () => {
    const html = row({ ...agent, action: "app.members", ...signed });
    const start = html.indexOf(reach);
    expect(start).toBeGreaterThan(-1);
    expect(html.slice(start, html.indexOf("Created:"))).not.toMatch(/stops/i);
  });
});
