import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiAccentLine from "./UiAccentLine.vue";

describe("UiAccentLine — de oranje streep onder een titel", () => {
  it("is een decoratieve span van 46×3px in de accentkleur", () => {
    const wrapper = mount(UiAccentLine);
    expect(wrapper.element.tagName).toBe("SPAN");
    expect(wrapper.attributes("aria-hidden")).toBe("true");
    expect(wrapper.classes()).toEqual(
      expect.arrayContaining([
        "h-[3px]",
        "w-[46px]",
        "rounded-sm",
        "bg-accent",
      ]),
    );
    expect(wrapper.classes()).not.toContain("peer-focus:w-full");
  });

  it("`grow`: groeit naar de volle breedte zolang de peer focus heeft", () => {
    const wrapper = mount(UiAccentLine, { props: { grow: true } });
    expect(wrapper.classes()).toContain("peer-focus:w-full");
  });

  it("laat layoutklassen en attributen van de aanroeper door", () => {
    const wrapper = mount(UiAccentLine, {
      attrs: { class: "self-start", "data-testid": "rule" },
    });
    expect(wrapper.classes()).toContain("self-start");
    expect(wrapper.attributes("data-testid")).toBe("rule");
  });
});
