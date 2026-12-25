/**
 * portal#3661: a revoke the server refuses because the secret was deleted after the page loaded leaves the row ended.
 * Its Approve button and select-to-sign checkbox go with it, not at the next reload (they read the row's updated grant).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import Page from "./Page.harness.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { beginEnhanced } from "$lib/test/stubs/app-forms";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import { grantsFixture, fixtureGrant } from "./grants.fixture";

let mounted: ReturnType<typeof mountComponent> | undefined;
const setup = () => {
  mounted = mountComponent(Page, { data: grantsFixture(), form: null } as never);
  flushSync();
  return mounted.target;
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-12T12:00:00Z"));
  setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
  vi.stubGlobal("fetch", vi.fn());
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetStubPage();
});

const revokeWith = async (root: HTMLElement, grant: object) => {
  const form = root.querySelector<HTMLFormElement>('form[action*="/revoke"]')!;
  const finish = await beginEnhanced(form);
  await finish({ type: "success", status: 200, data: { grant, operation: "revoke", appId: "app-example", alreadyRevoked: false } });
  flushSync();
  await tick(3);
};

describe("a late refused revoke updates the whole row (#3661)", () => {
  it("control: before the revoke the pending row offers Approve and the select checkbox", () => {
    const root = setup();
    expect(root.querySelector('form[action*="/approve"]')).not.toBeNull();
    expect(root.querySelector('input[type="checkbox"][aria-label^="Select to sign together"]')).not.toBeNull();
  });
  it("after the server answers 'secret deleted', neither Approve nor the checkbox is left", async () => {
    const root = setup();
    await revokeWith(root, { ...fixtureGrant, secretDeletedAt: "2026-11-12T11:59:00Z" });
    expect(root.textContent).toContain("Secret deleted at");
    expect(root.querySelector('form[action*="/approve"]')).toBeNull();
    expect(root.querySelector('input[type="checkbox"][aria-label^="Select to sign together"]')).toBeNull();
  });
  it("after a revoke that went through, Approve is gone too", async () => {
    const root = setup();
    await revokeWith(root, { ...fixtureGrant, revokedAt: "2026-11-12T11:59:00Z" });
    expect(root.querySelector('form[action*="/approve"]')).toBeNull();
  });
});
