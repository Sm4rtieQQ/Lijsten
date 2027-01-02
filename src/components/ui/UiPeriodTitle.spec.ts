import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiPeriodTitle from "./UiPeriodTitle.vue";

const props = { title: "Maandag", subtitle: "07-12" };

describe("UiPeriodTitle", () => {
  it("toont twee regels in een kop die een andere periode voorleest", () => {
    const w = mount(UiPeriodTitle, { props });
    expect(w.element.tagName).toBe("H2");
    expect(w.attributes("aria-live")).toBe("polite");
    expect([...w.element.children].map((el) => el.textContent)).toEqual([
      "Maandag",
      "07-12",
    ]);
  });

  it("kan de focus krijgen, maar staat niet in de tabvolgorde", () => {
    const w = mount(UiPeriodTitle, { props, attachTo: document.body });
    expect(w.attributes("tabindex")).toBe("-1");
    w.vm.focus();
    expect(document.activeElement).toBe(w.element);
    w.unmount();
  });
});
