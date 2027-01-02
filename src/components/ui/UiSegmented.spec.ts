import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import UiSegmented from "./UiSegmented.vue";

const options = [
  { value: "light", label: "Licht" },
  { value: "dark", label: "Donker" },
  { value: "system", label: "Systeem" },
] as const;

function setup(modelValue = "system") {
  const wrapper = mount(UiSegmented, {
    attachTo: document.body,
    props: {
      options,
      label: "Weergave",
      modelValue,
      "onUpdate:modelValue": (value: string) => {
        void wrapper.setProps({ modelValue: value });
      },
    },
  });
  const radios = () => wrapper.findAll('[role="radio"]');
  const checked = () =>
    radios()
      .filter((radio) => radio.attributes("aria-checked") === "true")
      .map((radio) => radio.text());
  return { wrapper, radios, checked };
}

describe("UiSegmented (LST-0053)", () => {
  it("is een radiogroup met een naam en een radio per optie", () => {
    const { wrapper, radios } = setup();
    const group = wrapper.get('[role="radiogroup"]');
    expect(group.attributes("aria-label")).toBe("Weergave");
    expect(radios().map((radio) => radio.text())).toEqual([
      "Licht",
      "Donker",
      "Systeem",
    ]);
    expect(
      radios().every((radio) => radio.attributes("type") === "button"),
    ).toBe(true);
    wrapper.unmount();
  });

  it("markeert de gekozen optie met aria-checked; alleen die staat in de tabvolgorde", () => {
    const { wrapper, radios, checked } = setup("dark");
    expect(checked()).toEqual(["Donker"]);
    expect(radios().map((radio) => radio.attributes("tabindex"))).toEqual([
      "-1",
      "0",
      "-1",
    ]);
    wrapper.unmount();
  });

  it("een klik kiest de optie", async () => {
    const { wrapper, radios, checked } = setup();
    await radios()[0]?.trigger("click");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["light"]);
    expect(checked()).toEqual(["Licht"]);
    wrapper.unmount();
  });

  it.each([
    ["ArrowRight", "light", "dark"],
    ["ArrowDown", "system", "light"],
    ["ArrowLeft", "light", "system"],
    ["ArrowUp", "dark", "light"],
    ["Home", "system", "light"],
    ["End", "light", "system"],
  ])("%s vanaf %s kiest %s en zet de focus erop", async (key, from, to) => {
    const { wrapper, radios } = setup(from);
    const start = radios().find(
      (radio) => radio.attributes("data-value") === from,
    );
    await start?.trigger("keydown", { key });
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([to]);
    expect((document.activeElement as HTMLElement | null)?.dataset.value).toBe(
      to,
    );
    wrapper.unmount();
  });

  // Met de grens van drie opties stonden er twee al onder elkaar terwijl ze nog
  // naast elkaar pasten.
  it.each([
    [2, "segments-two", "segments"],
    [3, "segments", "segments-two"],
  ])(
    "%i opties volgen alleen de grens `%s` (LST-0151)",
    (count, own, other) => {
      const wrapper = mount(UiSegmented, {
        props: {
          options: options.slice(0, count),
          label: "Weergave",
          modelValue: "light",
        },
      });
      const track = wrapper.get('[role="radiogroup"] > div').classes();
      expect(track).toContain(`@max-${own}:grid-flow-row`);
      expect(track).toContain(`@max-${own}:gap-2`);
      expect(track.join(" ")).not.toContain(`@max-${other}:`);
      wrapper.unmount();
    },
  );

  it("andere toetsen doen niets", async () => {
    const { wrapper, radios } = setup();
    await radios()[2]?.trigger("keydown", { key: "a" });
    expect(wrapper.emitted("update:modelValue")).toBeUndefined();
    wrapper.unmount();
  });
});
