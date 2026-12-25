/** portal#3641: what a person sees, and is offered, for a grant ended by a deleted secret. */
import { describe, expect, it } from "vitest";
import { render } from "svelte/server";
import Record from "./GrantRecord.svelte";
import Approval from "./GrantApproval.svelte";
import Page from "./+page.svelte";
import { fixtureGrant, grantsFixture } from "./grants.fixture";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";

const now = Date.parse("2026-12-25T12:00:00Z");
const at = "2026-12-25T10:00:00Z";
const ended = { ...fixtureGrant, secretDeletedAt: at };
const record = (g: object) =>
  render(Record, { props: { grant: g, approvalStatus: true, now, revokeAction: "?/revoke" } as never }).body;
const approval = (g: object) =>
  render(Approval, { props: { grant: g, enabled: true, now, offset: 0, onbegin: () => {} } as never }).body;

describe("a grant ended by a deleted secret", () => {
  it("says so, with the time, and not that it waits for approval", () => {
    const html = record(ended);
    expect(html).toContain("Secret deleted at");
    expect(html).toContain(at);
    expect(html).not.toContain("Waiting for approval");
  });
  it("an approved grant whose secret is deleted later reads Secret deleted, not Approved, and offers no Revoke", () => {
    const approvedThenEnded = { ...ended, activatedAt: "2026-12-24T09:00:00Z", allows: false };
    const html = record(approvedThenEnded);
    expect(html).toContain("Secret deleted at");
    expect(html).not.toContain("Approved on");
    expect(html).not.toMatch(/<button[^>]*>\s*Revoke\s*</);
  });
  it("offers no Revoke button", () => {
    expect(record(ended)).not.toMatch(/<button[^>]*>\s*Revoke\s*</);
  });
  it("renders no form at all for a grant ended this way, until a late revoke result has to be worded", () => {
    expect(record(ended)).not.toContain("<form");
    const late = render(Record, {
      props: { grant: ended, approvalStatus: true, now, revokeAction: "?/revoke", actionGrant: ended } as never,
    }).body;
    expect(late).toContain("<form");
    expect(late).not.toMatch(/type="submit"/);
  });
  it("words a revoke the page did not know was too late: No change, secret deleted at <time>", () => {
    const html = render(Record, {
      props: { grant: ended, approvalStatus: true, now, revokeAction: "?/revoke", actionGrant: ended } as never,
    }).body;
    expect(html).toContain(`No change. Secret deleted at ${at}.`);
    expect(html).not.toMatch(/<button[^>]*>\s*Revoke\s*</);
  });
  it("offers no Sign or Approve", () => {
    expect(approval(ended)).not.toMatch(/<button/);
  });
  it("control: the same grant without the stamp waits for approval, can be revoked and signed", () => {
    const live = { ...fixtureGrant, secretDeletedAt: null };
    expect(record(live)).toContain("Waiting for approval");
    expect(record(live)).toContain("Revoke");
    expect(approval(live)).toMatch(/<button/);
  });
});

describe("the grants page list", () => {
  const page = (g: object, signing = true) => {
    setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
    const d = grantsFixture(signing);
    try {
      return render(Page, { props: { data: { ...d, grants: { items: [g], total: 1 } }, form: null } as never }).body;
    } finally {
      resetStubPage();
    }
  };
  it("shows Secret deleted at <time> for the row and offers neither Sign nor Revoke", () => {
    const html = page(ended);
    expect(html).toContain("Secret deleted at");
    expect(html).toContain(at);
    expect(html).not.toContain("Waiting for approval");
    expect(html).not.toMatch(/action="[^"]*\?\/approve/);
    expect(html).not.toMatch(/>\s*Revoke\s*</);
  });
  it("control: the same row without the stamp offers Sign and Revoke", () => {
    const html = page({ ...fixtureGrant, secretDeletedAt: null });
    expect(html).toMatch(/action="[^"]*\?\/approve/);
    expect(html).toMatch(/>\s*Revoke\s*</);
  });
});
