import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import TaskRow from "./TaskRow.vue";
import UiCheck from "./ui/UiCheck.vue";
import type { Task } from "../types/app";

const TODAY = "2026-12-07";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    todoListId: "L1",
    name: "Tandarts bellen",
    description: null,
    plannedDate: TODAY,
    position: 0,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}

const mountRow = (t: Task, armed = false) =>
  mount(TaskRow, { props: { task: t, today: TODAY, armed } });

describe("TaskRow (LST-0041)", () => {
  it("toont de naam; open: geen data-done en een leeg vinkje", () => {
    const wrapper = mountRow(task());
    expect(wrapper.text()).toContain("Tandarts bellen");
    expect(wrapper.attributes("data-done")).toBeUndefined();
    const check = wrapper.findComponent(UiCheck);
    expect(check.attributes("data-checked")).toBeUndefined();
    expect(check.attributes("aria-label")).toBe("Taak afvinken");
  });

  it("afgerond: data-done, gevuld vinkje en het tijdstip van afronden", () => {
    const completedAt = new Date(2026, 11, 7, 14, 2).toISOString();
    const wrapper = mountRow(task({ completedAt, completedOn: TODAY }));
    expect(wrapper.attributes("data-done")).toBeDefined();
    const check = wrapper.findComponent(UiCheck);
    expect(check.attributes("data-checked")).toBeDefined();
    expect(check.attributes("aria-label")).toBe("Afvinken ongedaan maken");
    const meta = wrapper.get("[data-testid=task-meta]");
    expect(meta.text()).toBe("14:02");
    expect(meta.attributes("aria-hidden")).toBe("true");
    expect(wrapper.get("[data-testid=task-meta-sr]").text()).toBe(
      "Afgerond om 14:02",
    );
  });

  it("doorgerold: data-rolled-over en de oorspronkelijke dag", () => {
    const wrapper = mountRow(task({ plannedDate: "2026-12-04" }));
    expect(wrapper.attributes("data-rolled-over")).toBeDefined();
    const meta = wrapper.get("[data-testid=task-meta]");
    expect(meta.text()).toBe("was: 04-12");
    expect(meta.attributes("aria-hidden")).toBe("true");
    expect(wrapper.get("[data-testid=task-meta-sr]").text()).toBe(
      "Was gepland op vrijdag 04-12",
    );
  });

  it("doorgerold uit een vorig jaar: de dag met jaar", () => {
    const wrapper = mountRow(task({ plannedDate: "2025-12-30" }));
    expect(wrapper.get("[data-testid=task-meta]").text()).toBe(
      "was: 30-12-2025",
    );
  });

  it("zonder datum of op de eigen dag: geen meta en niet doorgerold", () => {
    for (const t of [task({ plannedDate: null }), task()]) {
      const wrapper = mountRow(t);
      expect(wrapper.attributes("data-rolled-over")).toBeUndefined();
      expect(wrapper.find("[data-testid=task-meta]").exists()).toBe(false);
    }
  });

  it("een afgeronde taak van een verleden plandag is niet doorgerold", () => {
    const wrapper = mountRow(
      task({
        plannedDate: "2026-12-01",
        completedAt: "2026-12-07T10:00:00.000Z",
        completedOn: TODAY,
      }),
    );
    expect(wrapper.attributes("data-rolled-over")).toBeUndefined();
  });

  it("meldt toggle via het vinkje en open via de naam (haak voor LST-0042)", async () => {
    const wrapper = mountRow(task());
    await wrapper.findComponent(UiCheck).trigger("click");
    expect(wrapper.emitted("toggle")).toHaveLength(1);
    await wrapper.get("[data-testid=task-name]").trigger("click");
    expect(wrapper.emitted("open")).toHaveLength(1);
    expect(wrapper.emitted("toggle")).toHaveLength(1);
  });

  it("de naam is een focusbare knop met de naam als toegankelijke naam (LST-0057)", async () => {
    const wrapper = mountRow(task());
    const name = wrapper.get("[data-testid=task-name]");
    expect(name.element.tagName).toBe("BUTTON");
    expect(name.attributes("type")).toBe("button");
    expect(name.attributes("tabindex")).toBeUndefined();
    expect(name.attributes("aria-haspopup")).toBe("dialog");
    expect(name.text()).toBe("Tandarts bellen");
  });

  it("de meta is voor een schermlezer sr-only tekst, niet een aria-label op een span (LST-0057)", () => {
    const wrapper = mountRow(task({ plannedDate: "2026-12-04" }));
    expect(wrapper.get("[data-testid=task-meta-sr]").classes("sr-only")).toBe(
      true,
    );
    expect(wrapper.find("[aria-label^='Was gepland']").exists()).toBe(false);
  });

  it("verwijderen: twee stappen via armed (aria-pressed en label, §8.6)", async () => {
    const wrapper = mountRow(task());
    const del = () => wrapper.get("[data-testid=task-delete]");
    expect(del().attributes("aria-pressed")).toBe("false");
    expect(del().attributes("aria-label")).toBe(
      "Taak verwijderen: Tandarts bellen",
    );
    await del().trigger("click");
    expect(wrapper.emitted("delete")).toHaveLength(1);

    await wrapper.setProps({ armed: true });
    expect(del().attributes("aria-pressed")).toBe("true");
    expect(del().attributes("aria-label")).toBe(
      "Bevestigen: taak verwijderen: Tandarts bellen",
    );
  });

  it("draagt het id voor latere sleepdoelen (data-task-id)", () => {
    expect(mountRow(task()).attributes("data-task-id")).toBe("t1");
  });
});

describe("TaskRow — slepen (LST-0043)", () => {
  it("heeft een sleephandvat dat pointerdown met de rij meldt; data-drag-id voor het doel", async () => {
    const wrapper = mountRow(task());
    expect(wrapper.attributes("data-drag-id")).toBe("t1");
    const handle = wrapper.get("[data-drag-handle]");
    expect(handle.attributes("aria-label")).toBe(
      "Sleep taak om te verplaatsen",
    );
    await handle.trigger("pointerdown");
    const [[, row]] = wrapper.emitted("handle-pointerdown")! as [
      [PointerEvent, HTMLElement | null],
    ];
    expect(row).toBe(wrapper.element);
  });

  it("toont slepen en de landingsplek in data-attributen", () => {
    const wrapper = mount(TaskRow, {
      props: { task: task(), today: TODAY, dragging: true, dropSide: "after" },
    });
    expect(wrapper.attributes("data-dragging")).toBe("true");
    expect(wrapper.attributes("data-drop")).toBe("after");
  });

  it("als zwevende kopie (ghost): geen data-drag-id en geen data-task-id, dus nooit een doel", () => {
    const wrapper = mount(TaskRow, {
      props: { task: task(), today: TODAY, ghost: true },
    });
    expect(wrapper.attributes("data-drag-id")).toBeUndefined();
    expect(wrapper.attributes("data-task-id")).toBeUndefined();
  });
});
