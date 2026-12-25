/** portal#3631: the grants page words a returned earlier grant as such, and a new grant still reads "Grant created.". */
import { afterEach, describe, expect, it } from "vitest";
import { render } from "svelte/server";
import Page from "./+page.svelte";
import { grantsFixture, fixtureGrant } from "./grants.fixture";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
function draw(form: unknown) {
  setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
  return render(Page, { props: { data: grantsFixture(true), form } as never }).body;
}
afterEach(resetStubPage);
const returned = { grant: fixtureGrant, appId: "app-example" };
const NOTICE = "a pending grant for the same holder, action and values already exists; its terms stand";

describe("the result of create and askRead", () => {
  it.each(["create", "askRead"])("%s: says an earlier pending grant was returned, and not that one was created", (operation) => {
    const html = draw({ ...returned, operation, repeatedWithOtherTerms: true });
    expect(html.toLowerCase()).toContain(NOTICE);
    expect(html).not.toContain("Grant created.");
    expect(html).toContain(fixtureGrant.createdAt); // the earlier grant is shown below the notice
  });
  it("speaks the notice from the live region, not 'Grant created.'", () => {
    const html = draw({ ...returned, operation: "create", repeatedWithOtherTerms: true });
    expect(html).toMatch(/class="sr-only">A pending grant for the same holder, action and values already exists; its terms stand\./);
    expect(html).not.toMatch(/class="sr-only">Grant created\./);
  });
  it("never calls it identical", () => {
    expect(draw({ ...returned, operation: "create", repeatedWithOtherTerms: true }).toLowerCase()).not.toContain("identical");
  });
  it.each(["create", "askRead"])("%s: a new grant, or a repeat with equal terms, keeps the plain confirmation", (operation) => {
    for (const form of [{ ...returned, operation }, { ...returned, operation, repeatedWithOtherTerms: false }]) {
      const html = draw(form);
      expect(html).toContain("Grant created.");
      expect(html.toLowerCase()).not.toContain("its terms stand");
    }
  });
});
