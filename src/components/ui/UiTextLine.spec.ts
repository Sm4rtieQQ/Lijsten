import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiTextLine from "./UiTextLine.vue";

describe("UiTextLine", () => {
  it.each([
    ["loading", ["text-sm", "text-center", "text-muted"]],
    ["muted", ["text-sm", "text-muted"]],
    ["empty", ["text-sm", "text-empty"]],
  ] as const)("toon %s", (tone, classes) => {
    const w = mount(UiTextLine, {
      props: { tone },
      slots: { default: "Lijstjes ophalen…" },
    });
    expect(w.element.tagName).toBe("P");
    expect(w.text()).toBe("Lijstjes ophalen…");
    expect(w.classes().sort()).toEqual([...classes].sort());
  });

  it("neemt de marge en de rol van de aanroeper over", () => {
    const w = mount(UiTextLine, { attrs: { class: "my-3", role: "status" } });
    expect(w.classes()).toContain("my-3");
    expect(w.attributes("role")).toBe("status");
  });
});
