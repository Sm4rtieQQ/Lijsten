import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiBanner from "./UiBanner.vue";

const mountTone = (tone: "success" | "negative") =>
  mount(UiBanner, { props: { tone }, slots: { default: "Tekst" } });

describe("UiBanner", () => {
  it("success: een rustige melding, groen met een lijn eromheen", () => {
    const w = mountTone("success");
    expect(w.text()).toBe("Tekst");
    expect(w.attributes("role")).toBe("status");
    expect(w.attributes("data-tone")).toBe("success");
    expect(w.classes()).toEqual(
      expect.arrayContaining([
        "border-success-line",
        "bg-success-soft",
        "text-success",
      ]),
    );
    expect(w.classes()).not.toContain("w-max");
  });

  it("negative: meteen voorgelezen, in de twee roden en zonder lijn", () => {
    const w = mountTone("negative");
    expect(w.attributes("role")).toBe("alert");
    expect(w.attributes("data-tone")).toBe("negative");
    expect(w.classes()).toEqual(
      expect.arrayContaining([
        "w-max",
        "border-transparent",
        "bg-negative-soft",
        "text-negative",
      ]),
    );
  });
});
