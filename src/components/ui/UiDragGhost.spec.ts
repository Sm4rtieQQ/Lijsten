import { mount } from "@vue/test-utils";
import { afterEach, describe, expect, it } from "vitest";

import UiDragGhost from "./UiDragGhost.vue";

const ghost = () => document.querySelector("[data-drag-ghost]");

describe("UiDragGhost", () => {
  let wrapper: ReturnType<typeof mount> | undefined;
  afterEach(() => wrapper?.unmount());

  it("hangt in de body, is geen klikdoel en bestaat niet voor de schermlezer", () => {
    wrapper = mount(UiDragGhost, { slots: { default: "<b>Melk</b>" } });
    expect(ghost()?.parentElement).toBe(document.body);
    expect(ghost()?.tagName).toBe("DIV");
    expect(ghost()?.textContent).toBe("Melk");
    expect(ghost()?.getAttribute("aria-hidden")).toBe("true");
    expect(ghost()?.hasAttribute("inert")).toBe(true);
    expect([...(ghost()?.classList ?? [])]).toEqual(
      expect.arrayContaining(["fixed", "pointer-events-none", "rotate-ghost"]),
    );
  });

  it("zet de tag, de plaats en de attributen van de aanroeper op de kopie", () => {
    wrapper = mount(UiDragGhost, {
      props: { tag: "ul" },
      attrs: { style: { left: "12px" }, "data-over-arrow": true },
    });
    expect(ghost()?.tagName).toBe("UL");
    expect(ghost()?.getAttribute("style")).toContain("left: 12px");
    expect(ghost()?.hasAttribute("data-over-arrow")).toBe(true);
  });

  it("is weg zodra de aanroeper hem weghaalt", () => {
    mount(UiDragGhost).unmount();
    expect(ghost()).toBeNull();
  });
});
