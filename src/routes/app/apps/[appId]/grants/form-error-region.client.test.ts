/**
 * portal#3654 (portal#2344, hrn:node:hadronmemory.com:hadron-portal:review:live-region-persistent-not-conditionally-mounted):
 * a screen reader announces a CHANGE inside a live region that already exists, so each form's error line is a region that is in
 * the DOM before any error, and the error text arrives inside it. The create form's lines used to be `{#if}<p role="alert">`.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { flushSync } from "svelte";
import Harness from "./Page.harness.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import { grantsFixture } from "./grants.fixture";
import { grantError } from "$lib/grants/types";

let mounted: ReturnType<typeof mountComponent> | undefined;
const setForm = (f: unknown) => { (mounted!.instance.setForm as (f: never) => void)(f as never); flushSync(); };
// The ask form's error line is already a mounted `<p role="alert">` (first alert in the form); the create form's is the region
// this change adds, found by its test id.
const region = (op: "create" | "askRead") =>
  mounted!.target.querySelector<HTMLElement>(
    op === "create" ? `form[action*="?/create"] [data-testid="create-error-region"]` : `form[action*="?/askRead"] [role="alert"]`,
  );

beforeEach(() => {
  setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
  mounted = mountComponent(Harness, { data: grantsFixture(true), form: null } as never);
});
afterEach(() => { mounted?.unmount(); mounted = undefined; resetStubPage(); });

for (const op of ["create", "askRead"] as const) {
  it(`${op}: the error region is in the DOM before any error, empty, and the error appears inside that same element`, async () => {
    await tick(2);
    const before = region(op);
    expect(before, `${op} form has no error region before an error`).not.toBeNull();
    expect(before!.textContent?.trim()).toBe("");
    expect(before!.closest("[role='status'],[role='alert'],[aria-live]")).not.toBeNull();

    const error = grantError("GRANT_TERMS_INVALID");
    setForm({ error, operation: op, appId: "app-example" });
    await tick(2);
    expect(region(op)).toBe(before);
    expect(before!.textContent).toContain(error);
  });
}

it("create: once an error shows, no conditionally mounted role=alert sits beside the region", async () => {
  await tick(2);
  setForm({ error: grantError("GRANT_TERMS_INVALID"), operation: "create", appId: "app-example" });
  await tick(2);
  expect(mounted!.target.querySelectorAll(`form[action*="?/create"] [role="alert"]`)).toHaveLength(0);
  expect(region("create")!.textContent).toContain(grantError("GRANT_TERMS_INVALID"));
});

// The page's own after-submit lines (a revoke or approval refusal, an approval whose list refresh failed) follow the same rule.
for (const id of ["page-error-region", "approval-refresh-region"]) {
  it(`${id}: mounted with the page, empty until its outcome`, async () => {
    await tick(2);
    const r = mounted!.target.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    expect(r, `${id} is not in the DOM before its outcome`).not.toBeNull();
    expect(r!.textContent?.trim()).toBe("");
    expect(r!.getAttribute("role")).toBe("status");
  });
}
it("page-error-region: a revoke refusal arrives inside the region that was already there", async () => {
  await tick(2);
  const before = mounted!.target.querySelector<HTMLElement>('[data-testid="page-error-region"]')!;
  const error = grantError("GRANT_NOT_FOUND");
  setForm({ error, operation: "revoke", appId: "app-example" });
  await tick(2);
  expect(mounted!.target.querySelector('[data-testid="page-error-region"]')).toBe(before);
  expect(before.textContent).toContain(error);
});
