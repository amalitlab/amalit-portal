// hadron-portal#3031 acceptance 3, the section a person sees: listed under the Agent, never as a Grant, revocable once.
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import EarlierGrants from "./EarlierGrants.svelte";
import { mountComponent } from "$lib/test/mountComponent";
import { beginEnhanced } from "$lib/test/stubs/app-forms";
import type { EarlierGrant } from "$lib/grants/earlier";

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });
const row = (id: string, name: EarlierGrant["name"], agent: string | null, revokedAt: string | null = null): EarlierGrant => ({
  id, name, grantedAt: "2026-01-01T00:00:00Z", revokedAt,
  worker: { id: `w-${id}`, name: `worker-${id}`, urn: `hrn:worker:example.test:team:${id}`, agent: agent ? { id: `a-${agent}`, name: agent, urn: `hrn:agent:example.test:${agent.toLowerCase()}` } : null },
});
const mountWith = (earlier: unknown, revokeAction: string | null = "?/revokeEarlier") => {
  mounted = mountComponent(EarlierGrants, { earlier, revokeAction: revokeAction ?? undefined } as never);
  flushSync();
  return mounted.target;
};

describe("the section for grants given before signed grants", () => {
  it("lists a row of each name under its Agent with the Agent's URN, and offers Revoke on a live row only", () => {
    const t = mountWith({ items: [row("1", "WORKERS_STAFF", "Engineer"), row("2", "APP_MEMBERS", "Engineer"), row("3", "TICKER_SUBSCRIBE_WORKERS", "Builder"), row("4", "WORKERS_STAFF", "Builder", "2026-02-01T00:00:00Z")], total: 4 });
    const text = t.textContent ?? "";
    expect(text).toContain("workers.staff");
    expect(text).toContain("app.members");
    expect(text).toContain("ticker.subscribe-workers");
    const urns = [...t.querySelectorAll("[title]")].map((e) => e.getAttribute("title") ?? "").join(" ");
    expect(`${text} ${urns}`).toContain("example.test:engineer");
    expect(text.indexOf("Builder")).toBeLessThan(text.indexOf("Engineer"));
    expect(t.querySelectorAll('form input[name="name"]')).toHaveLength(3);
    expect(text).toContain("Revoked");
  });
  it("says nothing of 'active' or 'allows' for a row, and never calls it a Grant to sign", () => {
    const t = mountWith({ items: [row("1", "WORKERS_STAFF", "Engineer")], total: 1 });
    expect(t.textContent).not.toMatch(/\bactive\b|\bpending\b|sign again/i);
    expect(t.querySelector("h2")?.textContent).toBe("Given before signed grants");
  });
  it("says it could not load them, not that there are none, when the read did not answer", () => {
    const t = mountWith(null);
    expect(t.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded");
    expect(t.textContent).not.toContain("No grants were given this way");
  });
  it("says there are none for an empty answer, and names a partial page", () => {
    expect(mountWith({ items: [], total: 0 }).textContent).toContain("No grants were given this way");
    mounted?.unmount();
    expect(mountWith({ items: [row("1", "WORKERS_STAFF", "Engineer")], total: 250 }).textContent).toContain("Showing 1 of 250.");
  });
  it("offers no Revoke without an action (an impersonated session)", () => {
    const t = mountWith({ items: [row("1", "WORKERS_STAFF", "Engineer")], total: 1 }, null);
    expect(t.querySelector("form")).toBeNull();
  });
  it("asks once, then sends the worker and the name the row was given under, and shows the answer", async () => {
    const t = mountWith({ items: [row("1", "APP_MEMBERS", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    expect(form.getAttribute("action")).toBe("?/revokeEarlier");
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    expect(t.textContent).toContain("Revoke this grant?");
    expect((form.querySelector('input[name="workerRef"]') as HTMLInputElement).value).toBe("w-1");
    expect((form.querySelector('input[name="name"]') as HTMLInputElement).value).toBe("APP_MEMBERS");
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "success", status: 200, data: { earlier: { revokedAt: "2026-02-01T00:00:00Z" } } });
    flushSync();
    expect(t.textContent).toContain("Revoked at 2026-02-01T00:00:00Z.");
    expect(t.querySelector('form button[type="submit"]')).toBeNull();
  });
  it("shows a refusal and keeps the row revocable", async () => {
    const t = mountWith({ items: [row("1", "WORKERS_STAFF", "Engineer")], total: 1 });
    const form = t.querySelector<HTMLFormElement>("form")!;
    t.querySelector<HTMLButtonElement>("form button")!.click();
    flushSync();
    await (await beginEnhanced(form, { update: vi.fn() }))({ type: "failure", status: 403, data: { error: "Only a manager can do that." } });
    flushSync();
    expect(t.querySelector('[role="alert"]')?.textContent).toBe("Only a manager can do that.");
    expect(t.querySelector('form button[type="submit"]')).not.toBeNull();
  });
});
