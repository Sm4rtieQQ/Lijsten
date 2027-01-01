import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import UiRow from "./UiRow.vue";

type Props = InstanceType<typeof UiRow>["$props"];
const mountRow = (props: Partial<Props> = {}, attrs = {}) =>
  mount(UiRow, { props: { size: "item", dragId: "a", ...props }, attrs });

describe("UiRow", () => {
  it("is een regel in een lijst, zonder toestand in de attributen", () => {
    const w = mountRow();
    expect(w.element.tagName).toBe("LI");
    expect(w.attributes("data-drag-id")).toBe("a");
    for (const name of ["data-done", "data-dragging", "data-drop"]) {
      expect(w.attributes(name)).toBeUndefined();
    }
  });

  it("zet de toestand in de attributen", () => {
    const w = mountRow(
      { done: true, dragging: true, dropSide: "after" },
      { "data-changed": true },
    );
    expect(w.attributes("data-done")).toBe("true");
    expect(w.attributes("data-dragging")).toBe("true");
    expect(w.attributes("data-drop")).toBe("after");
    expect(w.attributes("data-changed")).toBe("true");
  });

  it.each([
    ["item", ["min-h-item-row", "py-2", "mb-2.5"]],
    ["task", ["min-h-task-row", "py-1.5", "mb-2"]],
  ] as const)("maat %s", (size, classes) => {
    expect(mountRow({ size }).classes()).toEqual(
      expect.arrayContaining(["isolate", "border-row-line", ...classes]),
    );
  });

  it("de zwevende kopie heeft een schaduw, geen marge en geen id om op te slepen", () => {
    const w = mountRow({ ghost: true });
    expect(w.attributes("data-drag-id")).toBeUndefined();
    expect(w.classes()).toEqual(expect.arrayContaining(["m-0", "shadow-md"]));
    expect(w.classes()).not.toContain("mb-2.5");
    expect(w.classes()).not.toContain("border-row-line");
  });

  it("zonder handvat begint de inhoud op dezelfde afstand als de tussenruimte", () => {
    expect(mountRow().classes()).toContain("max-sm:pl-row-start");
    const classes = mountRow({ handle: false }).classes();
    expect(classes).toContain("pl-row-gap");
    expect(classes).toContain("motion-reduce:transition-none");
    expect(classes).not.toContain("max-sm:pl-row-start");
  });
});
