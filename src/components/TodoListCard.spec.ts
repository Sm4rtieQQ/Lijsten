import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import TodoListCard from "./TodoListCard.vue";
import type { TodoList } from "../types/app";

const todoList: TodoList = {
  id: "t1",
  title: "Werk",
  createdAt: "2026-12-07T10:00:00.000Z",
  updatedAt: "2026-12-07T10:00:00.000Z",
};

describe("TodoListCard (LST-0051)", () => {
  it("toont de naam en het aantal open taken, met de labels van een takenlijst", () => {
    const wrapper = mount(TodoListCard, { props: { todoList, openTasks: 3 } });
    expect(wrapper.get('[data-testid="list-title"]').text()).toBe("Werk");
    expect(wrapper.text()).toContain("3 open taken");
    expect(wrapper.attributes("aria-label")).toBe("Takenlijst Werk openen");
    expect(wrapper.attributes("data-drag-id")).toBe("t1");
    expect(wrapper.get("[data-drag-handle]").attributes("aria-label")).toBe(
      "Sleep takenlijst om te verplaatsen",
    );
    expect(
      wrapper.find('button[aria-label="Takenlijst Werk verwijderen"]').exists(),
    ).toBe(true);
  });

  it("enkelvoud, nul en onbekend", async () => {
    const wrapper = mount(TodoListCard, { props: { todoList, openTasks: 1 } });
    expect(wrapper.text()).toContain("1 open taak");
    await wrapper.setProps({ openTasks: 0 });
    expect(wrapper.text()).toContain("Geen open taken");
    await wrapper.setProps({ openTasks: null }); // nog nooit opgehaald
    expect(wrapper.text()).toContain("Taken ophalen…");
  });

  it("meldt openen, verwijderen en het handvat", async () => {
    const wrapper = mount(TodoListCard, { props: { todoList, openTasks: 0 } });
    await wrapper.trigger("click");
    await wrapper
      .get('button[aria-label="Takenlijst Werk verwijderen"]')
      .trigger("click");
    await wrapper.get("[data-drag-handle]").trigger("pointerdown");
    expect(wrapper.emitted("open")).toHaveLength(1);
    expect(wrapper.emitted("delete")).toHaveLength(1);
    expect(wrapper.emitted("handle-pointerdown")).toHaveLength(1);
  });

  it("sleeptoestand en de zwevende kopie, zoals een lijstkaart", () => {
    const placeholder = mount(TodoListCard, {
      props: { todoList, openTasks: 0, dragging: true, dropSide: "before" },
    });
    expect(placeholder.attributes("data-dragging")).toBeDefined();
    expect(placeholder.attributes("data-drop")).toBe("before");
    const ghost = mount(TodoListCard, {
      props: { todoList, openTasks: 0, ghost: true },
    });
    expect(ghost.attributes("data-drag-id")).toBeUndefined();
  });
});
