/** portal#3634: the sentence is what the person reads under each create door's form, as the refusal the action returns. */
import { afterEach, describe, expect, it } from "vitest";
import { render } from "svelte/server";
import Page from "./+page.svelte";
import { grantsFixture } from "./grants.fixture";
import { grantError } from "$lib/grants/types";
import { setStubPage, resetStubPage } from "$lib/test/stubs/app-stores";
function draw(form: unknown) {
  setStubPage("http://localhost/app/apps/app-example/grants", { appId: "app-example" });
  return render(Page, { props: { data: grantsFixture(true), form } as never }).body;
}
afterEach(resetStubPage);
const SENTENCE = "Too many grant requests are waiting to be signed. Withdraw one you no longer need, then try again.";
describe("a limit refusal on the grants page", () => {
  it.each(["create", "askRead"])("%s: shows the sentence once, in the form's alert", (operation) => {
    const html = draw({ error: grantError("GRANT_LIMIT_REACHED"), operation, appId: "app-example" });
    expect(html.split(SENTENCE).length - 1).toBe(1);
    expect(html).not.toContain("could not be completed");
  });
});
