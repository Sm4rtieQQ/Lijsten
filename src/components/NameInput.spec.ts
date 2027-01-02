import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import NameInput from "./NameInput.vue";

describe("NameInput (LST-0147)", () => {
  it.each([
    ["list", "Bijvoorbeeld: Boodschappen", "Bijv. Feest"],
    ["todoList", "Bijvoorbeeld: Werk", "Bijv. Werk"],
  ] as const)(
    "%s: een lang voorbeeld, en een kort dat de schermlezer overslaat",
    (kind, long, short) => {
      const wrapper = mount(NameInput, {
        props: { kind, modelValue: "" },
        attrs: { "aria-label": "Naam van het veld", autofocus: "" },
      });
      const input = wrapper.get("input");
      expect(input.attributes("placeholder")).toBe(long);
      expect(input.attributes("aria-label")).toBe("Naam van het veld");
      expect(input.attributes("autofocus")).toBeDefined();
      const example = wrapper.get("span");
      expect(example.text()).toBe(short);
      expect(example.attributes("aria-hidden")).toBe("true");
    },
  );

  it("geeft de tekst door met v-model", async () => {
    const wrapper = mount(NameInput, {
      props: { kind: "list", modelValue: "Markt" },
    });
    expect(wrapper.get("input").element.value).toBe("Markt");
    await wrapper.get("input").setValue("Feest");
    expect(wrapper.emitted("update:modelValue")).toEqual([["Feest"]]);
  });
});
