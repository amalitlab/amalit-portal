/**
 * portal#3676: a grant that is already ended (revoked, holder departed, secret deleted) offers no Revoke button:
 * pressing it could only answer "already revoked". A revoke sent before the page knew still ends in that message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushSync } from "svelte";
import Page from "./Page.harness.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { beginEnhanced } from "$lib/test/stubs/app-forms";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import { grantsFixture, fixtureGrant } from "./grants.fixture";

let mounted: ReturnType<typeof mountComponent> | undefined;
const setup = (over: object = {}) => {
  const data = grantsFixture();
  data.grants = { items: [{ ...fixtureGrant, ...over }], total: 1 };
  mounted = mountComponent(Page, { data, form: null } as never);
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

const revokeButton = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLButtonElement>('form[action*="/revoke"] button')].find((b) => b.textContent?.trim() === "Revoke") ?? null;
const ended = "2026-11-12T11:00:00Z";

describe("an ended row offers no Revoke (#3676)", () => {
  it("control: a live row offers Revoke", () => {
    expect(revokeButton(setup())).not.toBeNull();
  });
  it.each([
    ["revokedAt", { revokedAt: ended }],
    ["holderDepartedAt", { holderDepartedAt: ended }],
    ["secretDeletedAt", { secretDeletedAt: ended }],
  ])("a row loaded with %s offers no Revoke and no revoke form", (_stamp, over) => {
    const root = setup(over);
    expect(revokeButton(root)).toBeNull();
    expect(root.querySelector('form[action*="/revoke"]')).toBeNull();
  });
  it("an expired row (no stamp) keeps Revoke", () => {
    expect(revokeButton(setup({ expiresAt: "2026-11-01T00:00:00Z" }))).not.toBeNull();
  });
});

describe("a revoke sent before the page knew still says so (#3676)", () => {
  const send = async (root: HTMLElement, grant: object, alreadyRevoked: boolean) => {
    const form = root.querySelector<HTMLFormElement>('form[action*="/revoke"]')!;
    const finish = await beginEnhanced(form);
    await finish({ type: "success", status: 200, data: { grant, operation: "revoke", appId: "app-example", alreadyRevoked } });
    flushSync();
    await tick(3);
  };
  it.each([
    ["already revoked", { revokedAt: ended }, true, "Already revoked at"],
    ["revoked now", { revokedAt: ended }, false, "Revoked at"],
    ["holder departed", { holderDepartedAt: ended }, false, "No change. Holder departed at"],
    ["secret deleted", { secretDeletedAt: ended }, false, "No change. Secret deleted at"],
  ])("%s: the row says so and offers no Revoke afterwards", async (_n, over, already, text) => {
    const root = setup();
    await send(root, { ...fixtureGrant, ...over }, already);
    expect(root.textContent).toContain(text);
    expect(revokeButton(root)).toBeNull();
  });
});
