import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiSelect from "./UiSelect.vue";

const options = [
  { value: "a", label: "Taken" },
  { value: "b", label: "Werk" },
];

describe("UiSelect", () => {
  it("toont de opties met hun label en kiest de waarde van het model", () => {
    const wrapper = mount(UiSelect, {
      props: { modelValue: "b", options },
    });
    const select = wrapper.get("select");
    expect(select.findAll("option").map((o) => o.text())).toEqual([
      "Taken",
      "Werk",
    ]);
    expect(select.element.value).toBe("b");
  });

  it("meldt de gekozen waarde via v-model", async () => {
    const wrapper = mount(UiSelect, {
      props: { modelValue: "a", options },
    });
    await wrapper.get("select").setValue("b");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["b"]);
  });

  it("geeft aria-* en id door aan de select", () => {
    const wrapper = mount(UiSelect, {
      props: { modelValue: "a", options },
      attrs: { "aria-label": "Lijst", id: "lijst" },
    });
    const select = wrapper.get("select");
    expect(select.attributes("aria-label")).toBe("Lijst");
    expect(select.attributes("id")).toBe("lijst");
  });

  it("toont de focus zichtbaar met een rand, zoals UiInput", () => {
    const classes = mount(UiSelect, {
      props: { modelValue: "a", options },
    }).classes();
    expect(classes).toContain("border-b");
    expect(classes).toContain("focus:border-accent");
  });
});
