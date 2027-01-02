import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiBackRow from "./UiBackRow.vue";

describe("UiBackRow", () => {
  it("zet de knop terug links en de slot erachter", () => {
    const w = mount(UiBackRow, {
      props: { label: "Alle lijstjes" },
      slots: { default: "<i>rechts</i>" },
    });
    expect(w.element.tagName).toBe("HEADER");
    expect([...w.element.children].map((el) => el.tagName)).toEqual([
      "BUTTON",
      "I",
    ]);
    expect(w.get("button").text()).toBe("Alle lijstjes");
    expect(w.get("svg").attributes("aria-hidden")).toBe("true");
  });

  it("meldt `back` bij een tik op de knop", async () => {
    const w = mount(UiBackRow, { props: { label: "Mijn taken" } });
    await w.get("button").trigger("click");
    expect(w.emitted("back")).toHaveLength(1);
  });
});
