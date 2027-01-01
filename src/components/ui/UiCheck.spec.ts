import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import IconCheck from "../icons/IconCheck.vue";
import UiCheck from "./UiCheck.vue";

describe("UiCheck (AGENTS.md §8.5)", () => {
  it("is een knop met label als toegankelijke naam", () => {
    const wrapper = mount(UiCheck, {
      props: { checked: false, label: "Item afvinken" },
    });
    expect(wrapper.element.tagName).toBe("BUTTON");
    expect(wrapper.attributes("type")).toBe("button");
    expect(wrapper.attributes("aria-label")).toBe("Item afvinken");
  });

  it("zet data-checked alleen als het vakje aangevinkt is", async () => {
    const wrapper = mount(UiCheck, {
      props: { checked: false, label: "Item afvinken" },
    });
    expect(wrapper.attributes("data-checked")).toBeUndefined();

    await wrapper.setProps({ checked: true });
    expect(wrapper.attributes("data-checked")).toBeDefined();
  });

  it("tekent het gedeelde vinkje (LST-0085)", () => {
    const wrapper = mount(UiCheck, { props: { checked: true, label: "x" } });
    expect(wrapper.findAll("svg")).toHaveLength(1);
    expect(wrapper.findComponent(IconCheck).exists()).toBe(true);
  });

  it("meldt een klik", async () => {
    const wrapper = mount(UiCheck, { props: { checked: false, label: "x" } });
    await wrapper.trigger("click");
    expect(wrapper.emitted("click")).toHaveLength(1);
  });

  it("het klikvlak is nooit kleiner dan 44px (§9, LST-0137)", () => {
    const wrapper = mount(UiCheck, { props: { checked: false, label: "x" } });
    expect(wrapper.classes()).toContain("after:size-touch-grow");
  });
});
