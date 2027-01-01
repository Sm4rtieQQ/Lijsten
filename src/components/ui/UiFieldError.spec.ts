import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiFieldError from "./UiFieldError.vue";

describe("UiFieldError", () => {
  it("toont de tekst in het rood en wordt meteen voorgelezen", () => {
    const w = mount(UiFieldError, { slots: { default: "Geef een naam." } });
    expect(w.element.tagName).toBe("P");
    expect(w.text()).toBe("Geef een naam.");
    expect(w.attributes("role")).toBe("alert");
    expect(w.classes()).toEqual(
      expect.arrayContaining(["text-sm", "text-negative", "font-normal"]),
    );
  });

  it("medium: halfvet, in plaats van de gewone dikte", () => {
    const w = mount(UiFieldError, { props: { weight: "medium" } });
    expect(w.classes()).toContain("font-medium");
    expect(w.classes()).not.toContain("font-normal");
  });

  it("geeft de id en de plaats van de aanroeper door", () => {
    const w = mount(UiFieldError, { attrs: { id: "fout", class: "mt-2" } });
    expect(w.attributes("id")).toBe("fout");
    expect(w.classes()).toContain("mt-2");
  });
});
