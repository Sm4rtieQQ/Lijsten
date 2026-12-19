import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiSpinner from "./UiSpinner.vue";

describe("UiSpinner", () => {
  it("is decoratief: verborgen voor schermlezers", () => {
    const wrapper = mount(UiSpinner);
    expect(wrapper.attributes("aria-hidden")).toBe("true");
  });

  it("is standaard klein en kent een grote variant", () => {
    expect(mount(UiSpinner).attributes("data-size")).toBe("sm");
    expect(
      mount(UiSpinner, { props: { size: "lg" } }).attributes("data-size"),
    ).toBe("lg");
  });
});
