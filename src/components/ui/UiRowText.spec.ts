import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiRowText from "./UiRowText.vue";

describe("UiRowText", () => {
  it("is gewone tekst, geen knop, en geeft een tik door", async () => {
    let taps = 0;
    const w = mount(UiRowText, {
      attrs: { onClick: () => taps++ },
      slots: { default: "Melk" },
    });
    expect(w.element.tagName).toBe("SPAN");
    expect(w.element.textContent).toBe("Melk");
    expect(w.attributes("role")).toBeUndefined();
    await w.trigger("click");
    expect(taps).toBe(1);
  });

  it("is 44px hoog te raken en grijs met een streep als de rij af is", () => {
    expect(mount(UiRowText).classes()).toEqual(
      expect.arrayContaining([
        "after:h-touch",
        "group-data-done:text-done",
        "group-data-done:line-through",
      ]),
    );
  });

  it("breekt een lang woord af, zodat de knoppen in de rij blijven (LST-0154)", () => {
    expect(mount(UiRowText).classes()).toEqual(
      expect.arrayContaining(["min-w-0", "flex-1", "break-words"]),
    );
  });
});
