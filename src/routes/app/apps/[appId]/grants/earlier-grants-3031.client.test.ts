// hadron-portal#3031 acceptance 3, the section a person sees: listed under the Agent, never as a Grant, revocable once.
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync, tick } from "svelte";
import EarlierGrants from "./EarlierGrants.svelte";
import Harness from "./EarlierGrants.harness.svelte";
import { mountComponent } from "$lib/test/mountComponent";
import { beginEnhanced, kitAppliedResults, resetKitAppliedResults } from "$lib/test/stubs/app-forms";
import { navigationCalls, resetNavigationCalls } from "$lib/test/stubs/app-navigation";
import PageHarness from "./Page.harness.svelte";
import { grantsFixture } from "./grants.fixture";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import type { EarlierGrant } from "$lib/grants/earlier";

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; resetKitAppliedResults(); resetNavigationCalls(); });
const row = (id: string, name: EarlierGrant["name"], agent: string | null, revokedAt: string | null = null): EarlierGrant => ({
  id, name, grantedAt: "2026-01-01T00:00:00Z", revokedAt,
  worker: { id: `w-${id}`, name: `worker-${id}`, displayName: `worker-${id}`, urn: `hrn:worker:example.test:team:${id}`, agent: agent ? { id: `a-${agent}`, name: agent, urn: `hrn:agent:example.test:${agent.toLowerCase()}` } : null },
});
const mountWith = (earlier: unknown, revokeAction: string | null = "?/revokeEarlier") => {
  mounted = mountComponent(EarlierGrants, { earlier, appId: "app-a", revokeAction: revokeAction ?? undefined } as never);
  flushSync();
  return mounted.target;
};

describe("the section for the App grants that are not signed", () => {
  it("lists a row under its Agent with the Agent's URN, and offers Revoke on a live row only", () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer"), row("2", "TICKER_SUBSCRIBE_WORKERS", "Engineer"), row("3", "TICKER_SUBSCRIBE_WORKERS", "Builder"), row("4", "TICKER_SUBSCRIBE_WORKERS", "Builder", "2026-02-01T00:00:00Z")], total: 4 });
    const text = t.textContent ?? "";
    expect(text).toContain("ticker.subscribe-workers");
    const urns = [...t.querySelectorAll("[title]")].map((e) => e.getAttribute("title") ?? "").join(" ");
    expect(`${text} ${urns}`).toContain("example.test:engineer");
    expect(text.indexOf("Builder")).toBeLessThan(text.indexOf("Engineer"));
    expect(t.querySelectorAll('form input[name="name"]')).toHaveLength(3);
    expect(text).toContain("Revoked");
    expect(text).toContain("Not revoked");
    expect(text).not.toMatch(/\bLive\b/);
  });
  it("says nothing of 'active' or 'allows' for a row, and never calls it a Grant to sign", () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    expect(t.textContent).not.toMatch(/\bactive\b|\bpending\b|sign again/i);
    expect(t.textContent).not.toMatch(/allows (?!nothing)/i);
    expect(t.textContent).not.toContain("allows");
    expect(t.querySelector("h2")?.textContent).toBe("App grants");
    // #3666: the search box names the section the same way.
    expect(t.querySelector('[aria-label="Search App grants"]')).not.toBeNull();
  });
  it("says it could not load them, not that there are none, when the read did not answer", () => {
    const t = mountWith(null);
    expect(t.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded");
    expect(t.textContent).not.toContain("No grants were given this way");
  });
  it("says there are none for an empty answer, and names a partial page", () => {
    expect(mountWith({ items: [], total: 0 }).textContent).toContain("No grants were given this way");
    mounted?.unmount();
    expect(mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 250 }).textContent).toContain("Showing the newest 1 of 250. The older ones are not listed here.");
  });
  it("offers no Revoke without an action (an impersonated session)", () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 }, null);
    expect(t.querySelector("form")).toBeNull();
  });
  it("asks once, then sends the worker and the name the row was given under, and shows the answer", async () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    expect(form.getAttribute("action")).toBe("?/revokeEarlier");
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    expect(t.textContent).toContain("Revoke ticker.subscribe-workers from worker-1?");
    await new Promise((r) => setTimeout(r, 0));
    expect(document.activeElement?.textContent?.trim()).toBe("Cancel");
    expect((form.querySelector('input[name="workerRef"]') as HTMLInputElement).value).toBe("w-1");
    expect((form.querySelector('input[name="name"]') as HTMLInputElement).value).toBe("TICKER_SUBSCRIBE_WORKERS");
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "success", status: 200, data: { earlier: { revokedAt: "2026-02-01T00:00:00Z" } } });
    flushSync();
    expect(t.textContent).toContain("Revoked at Feb 1, 2026");
    expect(t.querySelector('form button[type="submit"]')).toBeNull();
    expect(navigationCalls.some((c) => c.fn === "invalidateAll")).toBe(true);
  });
  it("shows a refusal and keeps the row revocable", async () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "failure", status: 403, data: { error: "Only a manager can do that." } });
    flushSync();
    const line = t.querySelector('[data-testid="earlier-revoke-region"] p');
    expect(line?.textContent).toBe("Only a manager can do that.");
    expect(t.querySelector('form button[type="submit"]')).not.toBeNull();
    expect(document.activeElement).toBe(line);
  });
  it("never passes the browser's clock off as the revocation's time", async () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "success", status: 200, data: { earlier: { revokedAt: null } } });
    flushSync();
    expect(t.querySelector("form p")?.textContent?.trim()).toBe("Revoked");
  });
  it("hands a redirect (an expired session) to the framework, not to a refusal line", async () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "redirect", status: 303, location: "/signin" } as never);
    flushSync();
    expect(kitAppliedResults).toHaveLength(1);
    expect(t.querySelector('[role="alert"]')).toBeNull();
  });
  it("says it could not revoke on an error result, and keeps the row revocable", async () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "error", status: 500, error: new Error("x") } as never);
    flushSync();
    const line = t.querySelector('[data-testid="earlier-revoke-region"] p');
    expect(line?.textContent).toBe("This could not be revoked. Try again.");
    expect(t.querySelector('form button[type="submit"]')).not.toBeNull();
    expect(document.activeElement).toBe(line);
  });
  it.each([
    ["failure", { type: "failure", status: 403, data: { error: "Only a manager can do that." } }],
    ["error", { type: "error", status: 500, error: new Error("x") }],
  ])("leaves focus where the reader moved it while a revoke answering %s was pending", async (_kind, outcome) => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    // The confirm step focuses Cancel a tick after the press; let that happen before the reader moves.
    await new Promise((r) => setTimeout(r, 0));
    const answer = await beginEnhanced(form, { update: vi.fn() });
    const elsewhere = document.body.appendChild(document.createElement("button"));
    elsewhere.focus();
    await answer(outcome as never);
    flushSync();
    expect(t.querySelector('[data-testid="earlier-revoke-region"] p')).not.toBeNull();
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });
  it("keeps each row's state with its own grant when a newer row is prepended by a reload", () => {
    const a = row("a", "TICKER_SUBSCRIBE_WORKERS", "Engineer");
    const b = row("b", "TICKER_SUBSCRIBE_WORKERS", "Engineer");
    mounted = mountComponent(Harness, { earlier: { items: [a, b], total: 2 }, revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    const t = mounted.target;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    expect(t.textContent).toContain("Revoke ticker.subscribe-workers from worker-a?");
    (mounted.instance.setEarlier as (e: unknown) => void)({ items: [row("c", "TICKER_SUBSCRIBE_WORKERS", "Engineer"), a, b], total: 3 });
    flushSync();
    const open = [...t.querySelectorAll<HTMLFormElement>("form")].filter((f) => f.textContent?.includes("Revoke ticker.subscribe-workers from worker-a?"));
    expect(open).toHaveLength(1);
    expect((open[0].querySelector('input[name="workerRef"]') as HTMLInputElement).value).toBe("w-a");
    // Only the row that was asked about is confirming: the prepended row and the other one are not.
    expect(t.textContent?.match(/Revoke ticker\.subscribe-workers from/g)).toHaveLength(1);
  });
  it("keeps the table and says so when a reload fails after a page that answered", () => {
    mounted = mountComponent(Harness, { earlier: { items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 }, revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    (mounted.instance.setEarlier as (e: null) => void)(null);
    flushSync();
    const t = mounted.target;
    expect(t.textContent).toContain("ticker.subscribe-workers");
    expect(t.querySelector('[data-testid="earlier-stale-region"]')?.textContent).toContain("may be out of date");
  });
  it("never shows another App's kept rows after a failed read for a different App", () => {
    mounted = mountComponent(Harness, { earlier: { items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 }, revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    expect(mounted.target.textContent).toContain("worker-1");
    (mounted.instance.setEarlier as (e: null, a: string) => void)(null, "app-b");
    flushSync();
    expect(mounted.target.textContent).not.toContain("worker-1");
    expect(mounted.target.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded");
  });
  it("keeps the result and the focus in the table when the reload returns the row as revoked", async () => {
    const live = row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer");
    mounted = mountComponent(Harness, { earlier: { items: [live], total: 1 }, revokeAction: "?/revokeEarlier" } as never);
    flushSync();
    const t = mounted.target;
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "success", status: 200, data: { earlier: { revokedAt: "2026-02-01T00:00:00Z" } } });
    flushSync();
    await new Promise((r) => setTimeout(r, 0));
    (mounted.instance.setEarlier as (e: unknown) => void)({ items: [{ ...live, revokedAt: "2026-02-01T00:00:00Z" }], total: 1 });
    flushSync();
    expect(t.textContent).toContain("Revoked at Feb 1, 2026");
    expect(t.contains(document.activeElement) && document.activeElement !== t).toBe(true);
    expect(t.querySelector("form")).not.toBeNull();
  });
  it("shows a row that was already revoked with no form, and says what revoking does before it happens", () => {
    const t = mountWith({ items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer", "2026-02-01T00:00:00Z"), row("2", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 2 });
    expect(t.querySelectorAll("form")).toHaveLength(1);
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    expect(t.textContent).toContain("can no longer subscribe or unsubscribe other workers");
  });
});

describe("the page wiring", () => {
  const mountPage = (impersonating: boolean) => {
    setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
    const d = { ...grantsFixture(), impersonating, earlier: { items: [row("1", "TICKER_SUBSCRIBE_WORKERS", "Engineer")], total: 1 } };
    mounted = mountComponent(PageHarness, { data: d, form: null } as never);
    flushSync();
    return mounted.target;
  };
  afterEach(() => resetStubPage());
  it("offers Revoke to a manager and not to an impersonated session", () => {
    expect(mountPage(false).querySelector('form[action*="revokeEarlier"]')).not.toBeNull();
    mounted?.unmount();
    expect(mountPage(true).querySelector('form[action*="revokeEarlier"]')).toBeNull();
    expect(mounted!.target.textContent).toContain("worker-1");
  });
});
