import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiFormMessage from "./UiFormMessage.vue";

describe("UiFormMessage", () => {
  it("toont de tekst en leest hem voor zonder te onderbreken", () => {
    const w = mount(UiFormMessage, { slots: { default: "Vul alles in." } });
    expect(w.element.tagName).toBe("P");
    expect(w.text()).toBe("Vul alles in.");
    expect(w.attributes("role")).toBe("status");
    expect(w.attributes("aria-live")).toBe("polite");
    expect(w.classes()).toEqual(
      expect.arrayContaining(["min-h-form-message", "text-sm", "text-accent"]),
    );
  });

  it("staat er ook zonder tekst, met de id van de aanroeper", () => {
    const w = mount(UiFormMessage, { attrs: { id: "melding" } });
    expect(w.attributes("id")).toBe("melding");
    expect(w.text()).toBe("");
  });
});
