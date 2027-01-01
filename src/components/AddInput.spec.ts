import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import AddInput from "./AddInput.vue";

describe("AddInput (LST-0138)", () => {
  it.each([
    ["item", "Wat wil je onthouden?", "Nieuw item"],
    ["task", "Wat moet er gebeuren?", "Nieuwe taak"],
  ] as const)(
    "%s: een lange hint, en een korte die de schermlezer overslaat",
    (kind, long, short) => {
      const wrapper = mount(AddInput, {
        props: { kind, modelValue: "" },
        attrs: { "aria-label": "Naam van het veld" },
      });
      const input = wrapper.get("input");
      expect(input.attributes("placeholder")).toBe(long);
      expect(input.attributes("aria-label")).toBe("Naam van het veld");
      const hint = wrapper.get("span");
      expect(hint.text()).toBe(short);
      expect(hint.attributes("aria-hidden")).toBe("true");
    },
  );

  it("geeft de tekst door met v-model", async () => {
    const wrapper = mount(AddInput, {
      props: { kind: "item", modelValue: "Melk" },
    });
    expect(wrapper.get("input").element.value).toBe("Melk");
    await wrapper.get("input").setValue("Brood");
    expect(wrapper.emitted("update:modelValue")).toEqual([["Brood"]]);
  });
});
