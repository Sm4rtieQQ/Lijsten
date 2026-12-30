import { afterEach, describe, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";

import { calendarDays } from "../../lib/calendar";
import UiWeekGrid, { type WeekGridDay } from "./UiWeekGrid.vue";

const TODAY = "2026-12-30";

/** De vijf weken vanaf maandag 28 december 2026, of een pagina verderop. */
const daysOf = (page = 0): WeekGridDay[] =>
  calendarDays(TODAY, page).map((date) => ({
    date,
    text: String(Number(date.slice(-2))),
    label: `dag ${date}`,
    open: 0,
    done: 0,
    today: date === TODAY,
    past: date < TODAY,
    changed: false,
  }));

let wrapper: VueWrapper | undefined;
afterEach(() => wrapper?.unmount());

function setup(modelValue: string | null = TODAY, days = daysOf()) {
  const grid = mount(UiWeekGrid, {
    attachTo: document.body,
    props: {
      days,
      label: "28 dec – 31 jan 2027",
      modelValue,
      "onUpdate:modelValue": (value: string | null) => {
        void grid.setProps({ modelValue: value });
      },
    },
  });
  wrapper = grid;
  const cell = (date: string) => grid.get(`[data-date="${date}"]`);
  /** De dagen in de tabvolgorde: er hoort er altijd precies één te zijn. */
  const tabStops = () =>
    grid.findAll('[tabindex="0"]').map((el) => el.attributes("data-date"));
  return { grid, cell, tabStops };
}

const focusedDay = () =>
  (document.activeElement as HTMLElement | null)?.dataset.date;

describe("UiWeekGrid (LST-0085)", () => {
  it("is een groep met een naam, zeven verborgen dagnamen en 35 vakken", () => {
    const { grid } = setup();
    expect(grid.attributes("role")).toBe("group");
    expect(grid.attributes("aria-label")).toBe("28 dec – 31 jan 2027");
    const names = grid.findAll(':scope > [aria-hidden="true"]');
    expect(names.map((name) => name.text())).toEqual([
      "ma",
      "di",
      "wo",
      "do",
      "vr",
      "za",
      "zo",
    ]);
    expect(grid.findAll("button")).toHaveLength(35);
  });

  it("geeft elke dag door aan zijn vak", () => {
    const days = daysOf().map((day) =>
      day.date === "2026-12-29" ? { ...day, open: 4, changed: true } : day,
    );
    const { cell } = setup(TODAY, days);
    expect(cell("2026-12-29").text()).toBe("294");
    expect(cell("2026-12-29").attributes("aria-label")).toBe("dag 2026-12-29");
    expect(cell("2026-12-29").attributes("data-past")).toBeDefined();
    expect(cell("2026-12-29").attributes("data-changed")).toBeDefined();
    expect(cell(TODAY).attributes("aria-current")).toBe("date");
    expect(cell(TODAY).attributes("data-past")).toBeUndefined();
  });

  it("een klik kiest de dag", async () => {
    const { grid, cell } = setup();
    await cell("2027-01-04").trigger("click");
    expect(grid.emitted("update:modelValue")).toEqual([["2027-01-04"]]);
    expect(cell("2027-01-04").attributes("aria-pressed")).toBe("true");
    expect(cell(TODAY).attributes("aria-pressed")).toBe("false");
  });

  it.each([
    ["de gekozen dag", "2027-01-04", 0, "2027-01-04"],
    ["vandaag als er geen dag gekozen is", null, 0, TODAY],
    ["vandaag als de gekozen dag niet getoond is", "2027-03-01", 0, TODAY],
    ["de eerste dag als vandaag niet getoond is", null, 1, "2027-02-01"],
  ])("in de tabvolgorde staat alleen %s", (_name, chosen, page, expected) => {
    const { tabStops } = setup(chosen, daysOf(page));
    expect(tabStops()).toEqual([expected]);
  });

  it("de tabvolgorde volgt de focus en keert daarna terug naar de gekozen dag", async () => {
    const { grid, cell, tabStops } = setup();
    await cell(TODAY).trigger("focus");
    await cell(TODAY).trigger("keydown", { key: "ArrowDown" });
    expect(tabStops()).toEqual(["2027-01-06"]);
    (document.activeElement as HTMLElement).blur();
    await grid.vm.$nextTick();
    expect(tabStops()).toEqual([TODAY]);
  });

  it.each([
    ["ArrowLeft", "2027-01-06", "2027-01-05"],
    ["ArrowRight", "2027-01-03", "2027-01-04"],
    ["ArrowUp", "2027-01-06", "2026-12-30"],
    ["ArrowDown", "2026-12-30", "2027-01-06"],
    ["Home", "2027-01-06", "2027-01-04"],
    ["Home", "2027-01-04", "2027-01-04"],
    ["End", "2027-01-06", "2027-01-10"],
    ["End", "2027-01-10", "2027-01-10"],
  ])(
    "%s vanaf %s zet de focus op %s, zonder te kiezen",
    async (key, from, to) => {
      const { grid, cell } = setup();
      await cell(from).trigger("keydown", { key });
      expect(focusedDay()).toBe(to);
      expect(grid.emitted("update:modelValue")).toBeUndefined();
      expect(grid.emitted("page")).toBeUndefined();
    },
  );

  it.each([
    ["ArrowLeft", "2026-12-28", -1, "2026-12-27"],
    ["ArrowUp", "2026-12-30", -1, "2026-12-23"],
    ["PageUp", "2027-01-06", -1, "2026-12-02"],
    ["ArrowRight", "2027-01-31", 1, "2027-02-01"],
    ["ArrowDown", "2027-01-27", 1, "2027-02-03"],
    ["PageDown", "2027-01-06", 1, "2027-02-10"],
  ])(
    "%s vanaf %s meldt page (%i) met %s",
    async (key, from, direction, focus) => {
      const { grid, cell } = setup();
      await cell(from).trigger("keydown", { key });
      expect(grid.emitted("page")).toEqual([[{ direction, focus }]]);
    },
  );

  it("na het bladeren zet focusDay de focus op de gemelde dag; een onbekende dag doet niets", async () => {
    const { grid, tabStops } = setup();
    await grid.setProps({ days: daysOf(1) });
    grid.vm.focusDay("2027-02-10");
    await grid.vm.$nextTick();
    expect(focusedDay()).toBe("2027-02-10");
    expect(tabStops()).toEqual(["2027-02-10"]);
    grid.vm.focusDay(TODAY);
    expect(focusedDay()).toBe("2027-02-10");
  });

  it("houdt alleen bij de eigen toetsen het scrollen van de browser tegen", () => {
    const { cell } = setup();
    const prevented = (init: KeyboardEventInit) =>
      !cell("2027-01-06").element.dispatchEvent(
        new KeyboardEvent("keydown", { ...init, cancelable: true }),
      );
    for (const key of [
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
      "Home",
      "End",
      "PageUp",
      "PageDown",
    ]) {
      expect(prevented({ key }), key).toBe(true);
    }
    expect(prevented({ key: "Tab" })).toBe(false);
    expect(prevented({ key: "Enter" })).toBe(false);
    expect(prevented({ key: "ArrowLeft", altKey: true })).toBe(false);
  });

  it("andere toetsen en toetsen met Alt, Ctrl of Meta zijn niet van het raster", async () => {
    const { grid, cell } = setup();
    const start = cell("2026-12-28");
    (start.element as HTMLElement).focus();
    await start.trigger("keydown", { key: "a" });
    for (const modifier of ["altKey", "ctrlKey", "metaKey"]) {
      await start.trigger("keydown", { key: "ArrowLeft", [modifier]: true });
    }
    expect(focusedDay()).toBe("2026-12-28");
    expect(grid.emitted("page")).toBeUndefined();
  });
});
