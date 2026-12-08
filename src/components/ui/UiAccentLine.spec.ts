import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiAccentLine from "./UiAccentLine.vue";

describe("UiAccentLine — de oranje streep onder een titel", () => {
  it("is een decoratieve span", () => {
    const wrapper = mount(UiAccentLine);
    expect(wrapper.element.tagName).toBe("SPAN");
    expect(wrapper.attributes("aria-hidden")).toBe("true");
  });

  it("laat attributen van de aanroeper door", () => {
    const wrapper = mount(UiAccentLine, {
      attrs: { "data-testid": "rule" },
    });
    expect(wrapper.attributes("data-testid")).toBe("rule");
  });

  it("`grow`: groeit naar de volle breedte zolang de peer focus heeft", () => {
    const wrapper = mount(UiAccentLine, { props: { grow: true } });
    expect(wrapper.classes()).toContain("peer-focus:w-full");
  });
});
