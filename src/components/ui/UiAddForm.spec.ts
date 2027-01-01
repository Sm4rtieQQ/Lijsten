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

  it.each([
    ["item", ["h-add-field", "p-add-field-pad"]],
    ["task", ["h-add-field-sm", "p-1"]],
  ] as const)("maat %s", (size, classes) => {
    const w = mount(UiAddForm, { props: { size } });
    expect(w.classes()).toEqual(
      expect.arrayContaining(["border-form-line", "rounded-lg", ...classes]),
    );
  });
});
