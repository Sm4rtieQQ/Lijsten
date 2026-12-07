import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiTextarea from "./UiTextarea.vue";

describe("UiTextarea", () => {
  it("werkt met v-model in beide richtingen", async () => {
    const wrapper = mount(UiTextarea, {
      props: {
        modelValue: "eerst",
        "onUpdate:modelValue": (value: string | undefined) =>
          wrapper.setProps({ modelValue: value ?? "" }),
      },
    });
    const field = wrapper.get("textarea");
    expect(field.element.value).toBe("eerst");

    await field.setValue("daarna\nmeer");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([
      "daarna\nmeer",
    ]);

    await wrapper.setProps({ modelValue: "van buiten" });
    expect(field.element.value).toBe("van buiten");
  });

  it("geeft rows, maxlength en aria-* door aan de textarea", () => {
    const wrapper = mount(UiTextarea, {
      attrs: { rows: 4, maxlength: 2000, "aria-label": "Beschrijving" },
    });
    const field = wrapper.get("textarea");
    expect(field.attributes("rows")).toBe("4");
    expect(field.attributes("maxlength")).toBe("2000");
    expect(field.attributes("aria-label")).toBe("Beschrijving");
  });

  it("toont de focus zichtbaar met een rand, zoals UiInput", () => {
    const classes = mount(UiTextarea).classes();
    expect(classes).toContain("border-b");
    expect(classes).toContain("focus:border-accent");
  });
});
