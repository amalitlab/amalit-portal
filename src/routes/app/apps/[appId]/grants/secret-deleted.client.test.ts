/** portal#3641: the opened detail rows carry a Secret deleted row holding the time (the rows only exist once Grant details is open). */
import { afterEach, expect, it } from "vitest";
import { flushSync } from "svelte";
import { mountComponent } from "$lib/test/mountComponent";
import GrantRecord from "./GrantRecord.svelte";
import { fixtureGrant } from "./grants.fixture";

let m: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { m?.unmount(); m = undefined; });
const open = (grant: object) => {
  m = mountComponent(GrantRecord as never, { grant, holder: { id: "w", name: "Worker One" }, now: Date.parse("2026-12-25T12:00:00Z") } as never);
  flushSync();
  [...m.target.querySelectorAll("button")].find((b) => b.textContent?.includes("Grant details"))!.click();
  flushSync();
  return m.target;
};
const rowOf = (t: HTMLElement, label: string) => {
  const dt = [...t.querySelectorAll("dt")].find((d) => d.textContent?.trim() === label);
  return dt?.nextElementSibling?.textContent?.trim();
};

it("shows Secret deleted with its time in the detail rows", () => {
  expect(rowOf(open({ ...fixtureGrant, secretDeletedAt: "2026-12-25T10:00:00Z" }), "Secret deleted")).toBe("2026-12-25T10:00:00Z");
});
it("control: the row reads Not set when the grant was not ended that way", () => {
  expect(rowOf(open({ ...fixtureGrant, secretDeletedAt: null }), "Secret deleted")).toBe("Not set");
});
