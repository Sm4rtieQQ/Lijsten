import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

import ConfirmDeleteDialog from "./ConfirmDeleteDialog.vue";
import { stubDialog } from "../lib/testing/dialogStub";

/**
 * De Lijstjes-teksten staan in `HomeView.dialog.spec.ts` (§8.3); hier de
 * takenlijst-variant (LST-0051): dezelfde dialoog, eigen woorden, plus het
 * aantal open taken dat meegaat.
 */
describe("ConfirmDeleteDialog — takenlijst (LST-0051)", () => {
  let wrapper: VueWrapper | undefined;
  let restore: () => void;

  beforeEach(() => {
    restore = stubDialog();
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    restore();
  });

  async function open(openTasks: number): Promise<VueWrapper> {
    wrapper = mount(ConfirmDeleteDialog, {
      props: { list: { title: "Werk" }, kind: "todoList", openTasks },
      attachTo: document.body,
    });
    await nextTick();
    return wrapper;
  }

  it("teksten van een takenlijst, met het aantal open taken", async () => {
    const w = await open(3);
    expect(w.get("h2").text()).toBe(
      "Voer de naam in om de takenlijst te verwijderen",
    );
    expect(w.text()).toContain("TAKENLIJST VERWIJDEREN");
    expect(w.get("label").text()).toBe("Naam van de takenlijst");
    expect(w.get('[data-testid="delete-open-tasks"]').text()).toBe(
      "Verwijdert ook 3 open taken.",
    );
    expect(w.get("input").attributes("placeholder")).toBe("Werk");
  });

  it("enkelvoud, en geen regel zonder open taken", async () => {
    let w = await open(1);
    expect(w.get('[data-testid="delete-open-tasks"]').text()).toBe(
      "Verwijdert ook 1 open taak.",
    );
    w.unmount();
    w = await open(0);
    expect(w.find('[data-testid="delete-open-tasks"]').exists()).toBe(false);
  });

  it("de regel hoort bij het veld (aria-describedby)", async () => {
    const w = await open(2);
    const note = w.get('[data-testid="delete-open-tasks"]');
    expect(note.attributes("id")).toBeTruthy();
    expect(w.get("input").attributes("aria-describedby")).toBe(
      note.attributes("id"),
    );
  });

  it("alleen de exacte naam bevestigt; anders een inline fout", async () => {
    const w = await open(0);
    await w.get("input").setValue("werk");
    await w.get("form").trigger("submit");
    expect(w.emitted("confirm")).toBeUndefined();
    expect(w.get('[role="alert"]').text()).toBe("Naam komt niet overeen");

    await w.get("input").setValue(" Werk ");
    await w.get("form").trigger("submit");
    expect(w.emitted("confirm")).toHaveLength(1);
  });
});
