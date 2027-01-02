import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiAddForm from "./UiAddForm.vue";

describe("UiAddForm", () => {
  it("zet het veld in het kader, met de knop `Toevoegen` erachter", () => {
    const w = mount(UiAddForm, { slots: { default: "<input />" } });
    expect(w.element.tagName).toBe("FORM");
    expect(w.attributes("novalidate")).toBeDefined();
    expect([...w.element.children].map((el) => el.tagName)).toEqual([
      "INPUT",
      "BUTTON",
    ]);
    expect(w.get("button").attributes("type")).toBe("submit");
    expect(w.get("button").attributes("aria-label")).toBe("Toevoegen");
  });

  it("meldt `submit` één keer en laadt de pagina niet opnieuw", async () => {
    const w = mount(UiAddForm);
    const event = new Event("submit", { cancelable: true });
    w.element.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(w.emitted("submit")).toHaveLength(1);
  });

  it("is zo hoog als een rij (LST-0113)", () => {
    expect(mount(UiAddForm).classes()).toEqual(
      expect.arrayContaining([
        "border-form-line",
        "rounded-lg",
        "h-row",
        "p-add-field-pad",
      ]),
    );
  });
});
