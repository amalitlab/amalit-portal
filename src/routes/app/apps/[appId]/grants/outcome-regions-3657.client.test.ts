/**
 * portal#3657 (follow-up to portal#3654, hrn:node:hadronmemory.com:hadron-portal:review:live-region-persistent-not-conditionally-mounted):
 * 1. the page-level error region keeps its `current` guard, so a stale error cannot show while the page navigates between Apps;
 * 2. every line that reports the outcome of a submit (a revoke refusal on a grant row, on an earlier-grant row, a selection
 *    refusal, the "could not be refreshed" notice after a reload) is a region that is in the DOM before the outcome and
 *    receives the text, not a `{#if}<p role="alert">` that is inserted already populated.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import Harness from "./Page.harness.svelte";
import EarlierHarness from "./EarlierGrants.harness.svelte";
import EarlierGrants from "./EarlierGrants.svelte";
import GrantRecord from "./GrantRecord.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import { beginEnhanced, submitEnhancedWithResult } from "$lib/test/stubs/app-forms";
import { grantsFixture, fixtureGrant } from "./grants.fixture";
import { grantError } from "$lib/grants/types";
import type { EarlierGrant } from "$lib/grants/earlier";

let mounted: ReturnType<typeof mountComponent> | undefined;
beforeEach(() => setStubPage("http://localhost/app/apps/app-example/grants?offset=0", { appId: "app-example" }));
afterEach(() => { mounted?.unmount(); mounted = undefined; resetStubPage(); vi.restoreAllMocks(); });

const region = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
/** The rule: a region exists, empty and polite, before the outcome; the outcome lands in that same element; nothing is an alert. */
const expectRegionBefore = (root: ParentNode, id: string) => {
  const r = region(root, id);
  expect(r, `${id} is not in the DOM before its outcome`).not.toBeNull();
  expect(r!.textContent?.trim()).toBe("");
  expect(r!.getAttribute("role")).toBe("status");
  return r!;
};

describe("the page-level error region keeps its `current` guard (item 1)", () => {
  it("shows nothing while the route is not this App's, and shows the error once it is", async () => {
    setStubPage("http://localhost/app/apps/app-other/grants", { appId: "app-other" });
    const error = grantError("GRANT_NOT_FOUND");
    mounted = mountComponent(Harness, { data: grantsFixture(true), form: { error, operation: "revoke", appId: "app-example" } } as never);
    await tick(2);
    const r = expectRegionBefore(mounted.target, "page-error-region");
    expect(r.textContent).not.toContain(error);
    setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
    (mounted.instance.setData as (d: unknown) => void)(grantsFixture(true));
    await tick(2);
    expect(region(mounted.target, "page-error-region")).toBe(r);
    expect(r.textContent).toContain(error);
  });
});

describe("a revoke refusal on a grant row (GrantRecord)", () => {
  it("arrives inside a region that was already in the form, and nothing is a conditionally mounted alert", async () => {
    mounted = mountComponent(GrantRecord as never, { grant: fixtureGrant, holder: { id: "w", name: "Worker One" }, revokeAction: "?/revoke" } as never);
    flushSync();
    const form = mounted.target.querySelector<HTMLFormElement>('form[action="?/revoke"]')!;
    const before = expectRegionBefore(form, "revoke-refusal-region");
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "failure", status: 403, data: { error: "Only a manager can do that." } });
    flushSync();
    expect(region(form, "revoke-refusal-region")).toBe(before);
    expect(before.textContent).toContain("Only a manager can do that.");
    expect(mounted.target.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });
});

const row = (id: string, name: EarlierGrant["name"]): EarlierGrant => ({
  id, name, grantedAt: "2026-01-01T00:00:00Z", revokedAt: null,
  worker: { id: `w-${id}`, name: `worker-${id}`, displayName: `worker-${id}`, urn: `hrn:worker:example.test:team:${id}`, agent: null },
} as never);

describe("an earlier-grant row (RevokeEarlier)", () => {
  it("shows a refusal inside the region that was already in the row's form, focused", async () => {
    mounted = mountComponent(EarlierGrants, { earlier: { items: [row("1", "TICKER_SUBSCRIBE_WORKERS")], total: 1 }, appId: "app-a", revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    const form = mounted.target.querySelector<HTMLFormElement>("form")!;
    const before = expectRegionBefore(form, "earlier-revoke-region");
    form.querySelector<HTMLButtonElement>("button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "failure", status: 403, data: { error: "Only a manager can do that." } });
    flushSync();
    await new Promise((r) => setTimeout(r, 0));
    expect(region(form, "earlier-revoke-region")).toBe(before);
    expect(before.textContent).toContain("Only a manager can do that.");
    expect(document.activeElement).toBe(before.querySelector("p"));
    expect(mounted.target.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });
  it("says a reload failed inside a region the section already had", () => {
    mounted = mountComponent(EarlierHarness, { earlier: { items: [row("1", "TICKER_SUBSCRIBE_WORKERS")], total: 1 }, revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    const before = expectRegionBefore(mounted.target, "earlier-stale-region");
    (mounted.instance.setEarlier as (e: null) => void)(null);
    flushSync();
    expect(region(mounted.target, "earlier-stale-region")).toBe(before);
    expect(before.textContent).toContain("may be out of date");
    expect(mounted.target.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });
});

describe("a selection refusal (GrantSelection)", () => {
  it("arrives inside a region that was already beside the form", async () => {
    vi.spyOn(window, "open").mockReturnValue(null);
    vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    const g = (id: string) => ({ ...fixtureGrant, id, reason: `reason ${id}` });
    mounted = mountComponent(Harness, { data: { ...grantsFixture(), grants: { items: [g("g1"), g("g2")], total: 2 } }, form: null } as never);
    flushSync();
    const root = mounted.target;
    const before = expectRegionBefore(root, "selection-error-region");
    const box = root.querySelector<HTMLInputElement>("tbody input[type=checkbox]")!;
    box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); flushSync();
    await submitEnhancedWithResult(root.querySelector<HTMLFormElement>('form[action*="signSelection"]')!, { type: "failure", status: 400, data: { operation: "signSelection", error: "A selection can name at most 7 grants." } });
    flushSync();
    expect(region(root, "selection-error-region")).toBe(before);
    expect(before.textContent).toContain("A selection can name at most 7 grants.");
    // On `before`, not a re-found selector: a selector that matches nothing counts zero and would pass (#3665 A).
    expect(before.getAttribute("role")).toBe("status");
    expect(before.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });
});
