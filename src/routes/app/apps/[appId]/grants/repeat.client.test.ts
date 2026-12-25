/**
 * portal#3631 (blind review of #3637): a repeat returns the FIRST grant, so its id does not change. The live region that
 * speaks the result must still speak it again for each submission, not only when the grant id changes.
 */
import { afterEach, beforeEach, expect, it } from "vitest";
import { flushSync } from "svelte";
import Harness from "./Page.harness.svelte";
import { mountComponent, tick } from "$lib/test/mountComponent";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
import { grantsFixture, fixtureGrant } from "./grants.fixture";

let mounted: ReturnType<typeof mountComponent> | undefined;
const sr = () => mounted!.target.querySelector<HTMLElement>('[role="status"] p.sr-only');
const setForm = (f: unknown) => { (mounted!.instance.setForm as (f: never) => void)(f as never); flushSync(); };
const result = (extra: object) => ({ grant: fixtureGrant, appId: "app-example", operation: "create", ...extra });

beforeEach(() => setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" }));
afterEach(() => { mounted?.unmount(); mounted = undefined; resetStubPage(); });

it("speaks a repeat that returns the same grant id as a fresh announcement", async () => {
  mounted = mountComponent(Harness, { data: grantsFixture(), form: null } as never);
  setForm(result({ repeatedWithOtherTerms: false }));
  await tick(2);
  const first = sr();
  expect(first?.textContent).toBe("Grant created.");

  // Same grant id, the second submission is a repeat: the announcement is a new element carrying the notice.
  setForm(result({ repeatedWithOtherTerms: true }));
  await tick(2);
  const second = sr();
  expect(second?.textContent).toContain("its terms stand");
  expect(second).not.toBe(first);

  // And a second repeat with the same words is announced again too.
  setForm(result({ repeatedWithOtherTerms: true }));
  await tick(2);
  expect(sr()).not.toBe(second);
});
