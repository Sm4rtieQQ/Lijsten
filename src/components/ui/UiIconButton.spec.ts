import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiIconButton from "./UiIconButton.vue";

describe("UiIconButton", () => {
  it("gebruikt label als toegankelijke naam en is standaard type=button", () => {
    const wrapper = mount(UiIconButton, { props: { label: "Sluiten" } });
    expect(wrapper.attributes("aria-label")).toBe("Sluiten");
    expect(wrapper.attributes("type")).toBe("button");
  });

  it("zet geen aria-pressed als de knop niet gewapend kan worden", () => {
    const wrapper = mount(UiIconButton, { props: { label: "Account" } });
    expect(wrapper.attributes("aria-pressed")).toBeUndefined();
  });

  it("zet aria-pressed volgens armed (twee-staps, §8.6)", async () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Item verwijderen", variant: "ghost", armed: false },
    });
    expect(wrapper.attributes("aria-pressed")).toBe("false");

    await wrapper.setProps({ armed: true });
    expect(wrapper.attributes("aria-pressed")).toBe("true");
  });

  it("toont de gewapende stijl via aria-pressed, ook zonder hover (§8.6)", () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Item verwijderen", variant: "ghost", armed: true },
    });
    const classes = wrapper.classes();
    expect(classes).toContain("aria-pressed:bg-accent");
    expect(classes).toContain("aria-pressed:text-on-accent");
    // Een verborgen (reveal) knop wordt zichtbaar zodra hij gewapend is.
    const revealed = mount(UiIconButton, {
      props: { label: "x", variant: "ghost", armed: true, reveal: true },
    }).classes();
    expect(revealed).toContain("aria-pressed:opacity-100");
  });

  it("geeft aria-expanded en aria-controls door; open is oranje (§8.8)", () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Account en acties" },
      attrs: { "aria-expanded": true, "aria-controls": "account-panel" },
    });
    expect(wrapper.attributes("aria-expanded")).toBe("true");
    expect(wrapper.attributes("aria-controls")).toBe("account-panel");
    expect(wrapper.classes()).toContain("aria-expanded:bg-accent");
  });

  it("disabled: grijs en zonder hover, geen klik (LST-0085)", async () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Vijf weken eerder" },
      attrs: { disabled: true },
    });
    expect(wrapper.attributes("disabled")).toBeDefined();
    expect(wrapper.classes()).toEqual(
      expect.arrayContaining([
        "disabled:text-disabled",
        "disabled:border-line",
        "disabled:cursor-default",
      ]),
    );
    await wrapper.trigger("click");
    expect(wrapper.emitted("click")).toBeUndefined();
  });

  it("kan de focus krijgen via focus()", () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Account" },
      attachTo: document.body,
    });
    (wrapper.vm as unknown as { focus: () => void }).focus();
    expect(document.activeElement).toBe(wrapper.element);
    wrapper.unmount();
  });

  it("outline: het klikvlak eindigt op de onderrand en ligt boven (LST-0140)", () => {
    const wrapper = mount(UiIconButton, { props: { label: "Account" } });
    expect(wrapper.classes()).toEqual(
      expect.arrayContaining(["z-1", "after:size-touch", "after:-bottom-px"]),
    );
  });

  it("outline, open: alleen het klikvlak ligt boven het menu (LST-0144)", () => {
    const wrapper = mount(UiIconButton, {
      props: { label: "Account" },
      attrs: { "aria-expanded": true },
    });
    // `z-auto`: met een eigen laag bleef het klikvlak onder het menu (`z-5`).
    expect(wrapper.classes()).toEqual(
      expect.arrayContaining([
        "aria-expanded:z-auto",
        "aria-expanded:after:z-10",
      ]),
    );
  });

  it.each(["ghost", "close", "field"] as const)(
    "%s: het klikvlak van 44px ligt midden op de knop van 32px (§9, LST-0091)",
    (variant) => {
      const classes = mount(UiIconButton, {
        props: { label: "x", variant },
      }).classes();
      expect(classes).toEqual(
        expect.arrayContaining(["after:absolute", "after:size-touch"]),
      );
    },
  );

  it("ghost-round: het klikvlak is nooit kleiner dan 44px (§9, LST-0137)", () => {
    const classes = mount(UiIconButton, {
      props: { label: "x", variant: "ghost-round" },
    }).classes();
    expect(classes).toEqual(
      expect.arrayContaining(["after:absolute", "after:size-touch-grow"]),
    );
  });

  // Erboven ligt het klikvlak van de sync-pill.
  it("ghost-round: het klikvlak steekt niet boven de knop uit (LST-0149)", () => {
    const classes = mount(UiIconButton, {
      props: { label: "x", variant: "ghost-round" },
    }).classes();
    expect(classes).toContain("after:top-px");
    expect(classes).toContain("after:-translate-x-1/2");
    expect(classes).not.toContain("after:-translate-1/2");
  });

  it("reveal: verborgen tot hover of focus, maar altijd zichtbaar op smal en touch", () => {
    const hidden = mount(UiIconButton, {
      props: { label: "x", variant: "ghost", reveal: true },
    }).classes();
    expect(hidden).toEqual(
      expect.arrayContaining([
        "opacity-0",
        "group-hover:opacity-100",
        "focus:opacity-100",
        "max-sm:opacity-100",
        "pointer-coarse:opacity-100",
      ]),
    );
    const shown = mount(UiIconButton, {
      props: { label: "x", variant: "ghost" },
    }).classes();
    expect(shown).not.toContain("opacity-0");
  });
});
