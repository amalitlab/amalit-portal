/**
 * portal#3665 item B: `revokeOffered && confirming` in GrantRecord. A grant ended by a deleted secret offers no Revoke, so
 * a confirm prompt left open from before the page knew must not stay on screen: a second Revoke button would revoke nothing.
 * `confirming` is reset only when the `grant` prop changes, not when the page's action result (`actionGrant`) does, so this
 * is the one way to reach "confirming on, revoke not offered".
 */
import { afterEach, describe, expect, it } from "vitest";
import { flushSync } from "svelte";
import Harness from "./GrantRecord.harness.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { fixtureGrant } from "./grants.fixture";

let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; });

const CONFIRM = "Revoke this grant? It will no longer allow its action.";

describe("the revoke confirm prompt needs the revoke to be offered (#3665 B)", () => {
  it("control: pressing Revoke on a live grant asks to confirm", async () => {
    mounted = mountComponent(Harness as never, { grant: fixtureGrant, revokeAction: "?/revoke" } as never);
    flushSync();
    mounted.target.querySelector<HTMLButtonElement>('form[action="?/revoke"] button[type=submit]')!.click();
    flushSync();
    await tick(2);
    expect(mounted.target.textContent).toContain(CONFIRM);
  });
  it("a prompt open when the grant turns out ended by a deleted secret is gone, not left over", async () => {
    mounted = mountComponent(Harness as never, { grant: fixtureGrant, revokeAction: "?/revoke" } as never);
    flushSync();
    mounted.target.querySelector<HTMLButtonElement>('form[action="?/revoke"] button[type=submit]')!.click();
    flushSync();
    await tick(2);
    expect(mounted.target.textContent).toContain(CONFIRM);
    (mounted.instance.setActionGrant as (g: unknown) => void)({ ...fixtureGrant, secretDeletedAt: "2026-11-12T11:59:00Z" });
    flushSync();
    await tick(2);
    expect(mounted.target.textContent).toContain("Secret deleted at");
    expect(mounted.target.textContent).not.toContain(CONFIRM);
    expect(mounted.target.querySelector('form[action="?/revoke"] button[type=submit]')).toBeNull();
  });
});
