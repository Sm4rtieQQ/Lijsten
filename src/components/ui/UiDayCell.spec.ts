import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import IconCheck from "../icons/IconCheck.vue";
import UiDayCell from "./UiDayCell.vue";

const required = {
  text: "30",
  label: "woensdag 30 december, 3 open taken",
  selected: false,
};

describe("UiDayCell (LST-0085)", () => {
  it("is een knop met label als toegankelijke naam", () => {
    const wrapper = mount(UiDayCell, { props: required });
    expect(wrapper.element.tagName).toBe("BUTTON");
    expect(wrapper.attributes("type")).toBe("button");
    expect(wrapper.attributes("aria-label")).toBe(required.label);
  });

  it.each([
    ["open taken: het aantal", { open: 3 }, "303", false],
    ["open en afgerond: het aantal wint", { open: 3, done: 2 }, "303", false],
    ["alleen afgerond: het vinkje", { done: 2 }, "30", true],
    ["niets: leeg", {}, "30", false],
  ])("dag met %s", (_name, marks, text, check) => {
    const wrapper = mount(UiDayCell, { props: { ...required, ...marks } });
    expect(wrapper.text()).toBe(text);
    expect(wrapper.findComponent(IconCheck).exists()).toBe(check);
  });

  it.each([
    [0, "Niet ingepland0"],
    [4, "Niet ingepland4"],
  ])("breed toont altijd het aantal (%i), nooit het vinkje", (open, text) => {
    const wrapper = mount(UiDayCell, {
      props: {
        ...required,
        variant: "wide",
        text: "Niet ingepland",
        open,
        done: 2,
      },
    });
    expect(wrapper.text()).toBe(text);
    expect(wrapper.findComponent(IconCheck).exists()).toBe(false);
  });

  it("breed zonder aantal als dat onbekend is (LST-0077)", () => {
    const wrapper = mount(UiDayCell, {
      props: {
        ...required,
        variant: "wide",
        text: "Niet ingepland",
        open: null,
      },
    });
    expect(wrapper.text()).toBe("Niet ingepland");
  });

  it("de maand staat apart, zodat hij kan vervallen als hij niet past (LST-0150)", async () => {
    const wrapper = mount(UiDayCell, {
      props: { ...required, text: "1 jan", label: "vrijdag 1 januari" },
    });
    expect(wrapper.text()).toBe("1 jan");
    const month = wrapper.get("span > span");
    expect(month.text()).toBe("jan");
    expect(month.classes()).toContain("@max-day-month:hidden");
    expect(wrapper.attributes("aria-label")).toBe("vrijdag 1 januari");

    await wrapper.setProps({ text: "2" });
    expect(wrapper.find("span > span").exists()).toBe(false);
    await wrapper.setProps({ variant: "wide", text: "Niet ingepland" });
    expect(wrapper.find("span > span").exists()).toBe(false);
  });

  it("het vak en de regel met het aantal groeien mee met een grote letter (LST-0150)", () => {
    const wrapper = mount(UiDayCell, { props: required });
    expect(wrapper.classes()).toContain("min-h-touch");
    expect(wrapper.classes()).not.toContain("h-touch");
    // De grens van de maand in `ch` rekent met de letter van het nummer.
    expect(wrapper.classes()).toEqual(
      expect.arrayContaining(["@container", "text-sm"]),
    );
    expect(wrapper.get("span:last-child").classes()).toContain("h-day-count");
  });

  it("zet de toestand in attributen, en laat ze weg als hij niet geldt", async () => {
    const wrapper = mount(UiDayCell, { props: required });
    expect(wrapper.attributes("aria-pressed")).toBe("false");
    expect(wrapper.attributes("aria-current")).toBeUndefined();
    expect(wrapper.attributes("data-past")).toBeUndefined();
    expect(wrapper.attributes("data-changed")).toBeUndefined();

    await wrapper.setProps({
      selected: true,
      today: true,
      past: true,
      changed: true,
    });
    expect(wrapper.attributes("aria-pressed")).toBe("true");
    expect(wrapper.attributes("aria-current")).toBe("date");
    expect(wrapper.attributes("data-past")).toBeDefined();
    expect(wrapper.attributes("data-changed")).toBeDefined();
  });

  it("de rand van vandaag geldt niet tijdens een wijziging, dus die wint altijd", () => {
    const classes = mount(UiDayCell, { props: required }).classes();
    expect(classes).toContain(
      "aria-[current=date]:not-data-changed:border-accent",
    );
    expect(classes).toContain("data-changed:border-accent-line");
  });

  it("met minder beweging verandert de kleur zonder overgang", () => {
    const classes = mount(UiDayCell, { props: required }).classes();
    expect(classes).toContain("motion-reduce:transition-none");
  });

  it("meldt een klik en kan de focus krijgen via focus()", async () => {
    const wrapper = mount(UiDayCell, {
      props: required,
      attachTo: document.body,
    });
    await wrapper.trigger("click");
    expect(wrapper.emitted("click")).toHaveLength(1);
    wrapper.vm.focus();
    expect(document.activeElement).toBe(wrapper.element);
    wrapper.unmount();
  });
});
