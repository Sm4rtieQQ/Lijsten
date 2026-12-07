import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import SectionSwitch from "./SectionSwitch.vue";
import type { Section } from "../lib/storage";

function mountSwitch(section: Section = "lists") {
  const wrapper = mount(SectionSwitch, {
    props: {
      modelValue: section,
      "onUpdate:modelValue": (value: Section) =>
        wrapper.setProps({ modelValue: value }),
    },
    attachTo: document.body,
  });
  return wrapper;
}

const tab = (wrapper: ReturnType<typeof mountSwitch>, name: string) =>
  wrapper.get(`[role=tab][data-section=${name}]`);

describe("SectionSwitch — [ Lijstjes | Taken ] (LST-0041)", () => {
  it("is een tablist met twee tabs, de gekozen tab aria-selected", () => {
    const wrapper = mountSwitch();
    expect(wrapper.get("[role=tablist]").attributes("aria-label")).toBe(
      "Onderdeel",
    );
    const tabs = wrapper.findAll("[role=tab]");
    expect(tabs.map((t) => t.text())).toEqual(["Lijstjes", "Taken"]);
    expect(tab(wrapper, "lists").attributes("aria-selected")).toBe("true");
    expect(tab(wrapper, "tasks").attributes("aria-selected")).toBe("false");
    expect(tab(wrapper, "lists").attributes("tabindex")).toBe("0");
    expect(tab(wrapper, "tasks").attributes("tabindex")).toBe("-1");
    expect(tab(wrapper, "tasks").attributes("aria-controls")).toBe(
      "section-panel-tasks",
    );
    wrapper.unmount();
  });

  it("klikken kiest de sectie", async () => {
    const wrapper = mountSwitch();
    await tab(wrapper, "tasks").trigger("click");
    expect(wrapper.props("modelValue")).toBe("tasks");
    expect(tab(wrapper, "tasks").attributes("aria-selected")).toBe("true");
    wrapper.unmount();
  });

  it("pijltjes wisselen en zetten de focus op de nieuwe tab", async () => {
    const wrapper = mountSwitch();
    await tab(wrapper, "lists").trigger("keydown", { key: "ArrowRight" });
    expect(wrapper.props("modelValue")).toBe("tasks");
    expect(document.activeElement).toBe(tab(wrapper, "tasks").element);
    await tab(wrapper, "tasks").trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.props("modelValue")).toBe("lists");
    expect(document.activeElement).toBe(tab(wrapper, "lists").element);
    // Rondgaand: links vanaf de eerste is de laatste.
    await tab(wrapper, "lists").trigger("keydown", { key: "ArrowLeft" });
    expect(wrapper.props("modelValue")).toBe("tasks");
    wrapper.unmount();
  });
});
