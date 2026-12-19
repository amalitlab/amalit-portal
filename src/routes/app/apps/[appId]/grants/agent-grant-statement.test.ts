import { describe, expect, it } from "vitest";
import { render } from "svelte/server";
import Record from "./GrantRecord.svelte";
import { fixtureGrant } from "./grants.fixture";

// hadron-portal#3031: the rules split by holder (hrn:node:hadronmemory.com:specs:cor:acl:140:04, :06, :08).
const row = (changes: object) =>
  render(Record, {
    props: { grant: { ...fixtureGrant, ...changes } } as never,
  }).body;

const reach = "Reaches this Agent's live workers in the App, never its headless runs.";
const signer =
  "Allows nothing while the person who signed it does not manage the App, and nothing ever again if their account is erased.";

describe("an Agent's grant states how far it reaches and what its signer decides", () => {
  it.each(["workers.staff", "app.members", "schedule.create"])(
    "shows both sentences on an Agent's %s grant",
    (action) => {
      const html = row({ holderKind: "AGENT", holderId: "agent-example", action });
      expect(html).toContain(reach);
      expect(html).toContain(signer);
    },
  );
  it.each(["workers.staff", "app.members"])(
    "shows neither sentence on a worker's %s grant",
    (action) => {
      const html = row({ holderKind: "WORKER", action });
      expect(html).not.toContain("live workers in the App");
      expect(html).not.toContain("person who signed it");
    },
  );
  it("never says the grant stops", () => {
    expect(row({ holderKind: "AGENT", action: "app.members" })).not.toMatch(/stops/i);
  });
});
