import { afterEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";

import UiDateField from "./UiDateField.vue";

/**
 * Het datumveld (LST-0051): de datum staat als NL-tekst in een knop, los van
 * de taal van browser of apparaat (een native `type="date"` toont die van het
 * apparaat, bv. mm/dd/jjjj). De knop opent de native kiezer; de waarde blijft
 * ISO (`YYYY-MM-DD`), leeg = geen datum.
 */
describe("UiDateField", () => {
  let wrapper: VueWrapper | undefined;
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.restoreAllMocks();
  });

  function mountField(modelValue: string) {
    wrapper = mount(UiDateField, {
      props: {
        modelValue,
        label: "Datum",
        "onUpdate:modelValue": (value: string) =>
          wrapper!.setProps({ modelValue: value }),
      },
      attachTo: document.body,
    });
    return wrapper;
  }
  const button = () => wrapper!.get('[data-testid="date-field-open"]');
  const input = () => wrapper!.get<HTMLInputElement>('input[type="date"]');

  it("toont een datum als '07/12/2026', welke taal het apparaat ook heeft", () => {
    mountField("2026-12-07");
    expect(button().text()).toBe("07/12/2026");
    expect(button().attributes("type")).toBe("button");
    expect(button().attributes("aria-label")).toBe(
      "Datum: 07/12/2026. Kies een datum",
    );
    expect(button().attributes("data-empty")).toBeUndefined();
    // De native input houdt de ISO-waarde; hij is onzichtbaar en geen tabstop.
    expect(input().element.value).toBe("2026-12-07");
    expect(input().attributes("tabindex")).toBe("-1");
    expect(input().attributes("aria-hidden")).toBe("true");
  });

  it("zonder datum: 'Geen datum' en geen wisknop", () => {
    mountField("");
    expect(button().text()).toBe("Geen datum");
    expect(button().attributes("data-empty")).toBeDefined();
    expect(button().attributes("aria-label")).toBe(
      "Datum: geen datum. Kies een datum",
    );
    expect(wrapper!.find('button[aria-label="Datum wissen"]').exists()).toBe(
      false,
    );
  });

  it("de knop opent de native kiezer met showPicker()", async () => {
    mountField("2026-12-07");
    const showPicker = vi.fn();
    Object.defineProperty(input().element, "showPicker", { value: showPicker });
    await button().trigger("click");
    expect(showPicker).toHaveBeenCalledTimes(1);
  });

  it("showPicker() werkt niet: een klik op de input als terugval, zonder hem te focussen", async () => {
    mountField("2026-12-07");
    const click = vi.spyOn(input().element, "click");
    Object.defineProperty(input().element, "showPicker", {
      value: () => {
        throw new Error("NotAllowedError");
      },
    });
    await button().trigger("click");
    expect(click).toHaveBeenCalledTimes(1);
    // De input is aria-hidden: focus erop zou een verborgen element focussen.
    expect(document.activeElement).not.toBe(input().element);
  });

  it("kiest de manier van openen: de knop met showPicker, anders tikt men op de input zelf", () => {
    const proto = HTMLInputElement.prototype as { showPicker?: () => void };
    const had = Object.prototype.hasOwnProperty.call(proto, "showPicker");
    const original = proto.showPicker;
    try {
      proto.showPicker = () => {};
      mountField("2026-12-07");
      expect(wrapper!.attributes("data-picker")).toBe("button");
      wrapper!.unmount();

      delete proto.showPicker;
      mountField("2026-12-07");
      expect(wrapper!.attributes("data-picker")).toBe("tap");
      // De input blijft buiten de tabvolgorde en de toegankelijkheidsboom.
      expect(input().attributes("tabindex")).toBe("-1");
      expect(input().attributes("aria-hidden")).toBe("true");
    } finally {
      if (had && original) proto.showPicker = original;
      else delete proto.showPicker;
    }
  });

  it("een gekozen datum komt als ISO terug en de tekst volgt", async () => {
    mountField("2026-12-07");
    await input().setValue("2027-01-01");
    expect(wrapper!.emitted("update:modelValue")?.at(-1)).toEqual([
      "2027-01-01",
    ]);
    expect(button().text()).toBe("01/01/2027");
  });

  it("wissen maakt de datum leeg", async () => {
    mountField("2026-12-07");
    const clear = wrapper!.get('button[aria-label="Datum wissen"]');
    expect(clear.find("svg[aria-hidden=true]").exists()).toBe(true);
    await clear.trigger("click");
    expect(wrapper!.emitted("update:modelValue")?.at(-1)).toEqual([""]);
    expect(button().text()).toBe("Geen datum");
    // De wisknop is weg; de focus staat weer op het veld.
    expect(document.activeElement).toBe(button().element);
  });

  it("een waarde die de formatter niet kent, toont zichzelf (tekst en wisknop kloppen)", () => {
    mountField("20260-01-01");
    expect(button().text()).toBe("20260-01-01");
    expect(button().attributes("data-empty")).toBeUndefined();
    expect(wrapper!.find('button[aria-label="Datum wissen"]').exists()).toBe(
      true,
    );
  });
});
