import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

import UiDragHandle from "./UiDragHandle.vue";

describe("UiDragHandle", () => {
  it("is een knop met een naam, een icoon en data-drag-handle (§8.14)", () => {
    const w = mount(UiDragHandle, { props: { label: "Sleep item" } });
    expect(w.element.tagName).toBe("BUTTON");
    expect(w.attributes("type")).toBe("button");
    expect(w.attributes("aria-label")).toBe("Sleep item");
    expect(w.attributes("data-drag-handle")).toBe("");
    expect(w.find("svg").exists()).toBe(true);
    expect(w.classes()).toContain("touch-none");
  });

  it("geeft pointerdown door en houdt een klik bij zich", async () => {
    const onPointerdown = vi.fn();
    const onParentClick = vi.fn();
    const w = mount({
      components: { UiDragHandle },
      setup: () => ({ onPointerdown, onParentClick }),
      template:
        '<div @click="onParentClick"><UiDragHandle label="Sleep" @pointerdown="onPointerdown" /></div>',
    });
    await w.get("button").trigger("pointerdown");
    await w.get("button").trigger("click");
    expect(onPointerdown).toHaveBeenCalledOnce();
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it("in een rij loopt het klikvlak door tot de schermrand (LST-0152)", () => {
    const w = mount(UiDragHandle, { props: { label: "Sleep" } });
    expect(w.classes()).toEqual(
      expect.arrayContaining([
        "after:min-h-touch",
        "after:-left-handle-edge",
        "after:right-0",
      ]),
    );
  });

  it("op een kaart is het klikvlak 44 bij 44px (LST-0140)", () => {
    const w = mount(UiDragHandle, {
      props: { label: "Sleep", placement: "card" },
    });
    expect(w.classes()).toEqual(
      expect.arrayContaining(["after:h-touch", "after:w-touch"]),
    );
    expect(w.classes()).not.toContain("after:-left-handle-edge");
  });

  it("in de zwevende kopie houdt de cursor vast", () => {
    const w = mount(UiDragHandle, {
      props: { label: "Sleep", grabbing: true },
    });
    expect(w.classes()).toContain("cursor-grabbing");
    expect(w.classes()).not.toContain("cursor-grab");
  });
});
