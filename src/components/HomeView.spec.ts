import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import type { User } from "@supabase/supabase-js";

import type { TodoList } from "../types/app";

const todoListMocks = vi.hoisted(() => ({ createTodoList: vi.fn() }));
vi.mock("../composables/useTodoLists", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../composables/useTodoLists")>();
  return {
    useTodoLists: () => ({
      ...real.useTodoLists(),
      createTodoList: todoListMocks.createTodoList,
    }),
  };
});

import HomeView from "./HomeView.vue";
import { useAuth } from "../composables/useAuth";
import { handleBack } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { useTodoLists } from "../composables/useTodoLists";
import { createList } from "../types/app";

const AUTH = useAuth();
const ACCOUNT_BUTTON = 'button[aria-label="Account en acties"]';

describe("HomeView (accountmenu, AGENTS.md §8.8)", () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    AUTH.user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
    AUTH.error.value = null;
  });

  afterEach(() => {
    wrapper?.unmount();
    AUTH.user.value = null;
  });

  it("toont het accountmenu in de exacte volgorde bij openen", async () => {
    wrapper = mount(HomeView);
    // Menu is standaard gesloten.
    expect(wrapper.get("#account-panel").attributes("hidden")).toBeDefined();

    await wrapper.get(ACCOUNT_BUTTON).trigger("click");

    expect(wrapper.get("#account-panel").attributes("hidden")).toBeUndefined();
    const items = wrapper
      .findAll("#account-panel > *")
      .map((el) => el.text().trim())
      .filter(Boolean);
    expect(items).toEqual([
      "+ Nieuw lijstje",
      "Account",
      "piet@voorbeeld.nl",
      "Uitloggen",
    ]);
  });

  it("zet aria-expanded op de accountknop (de oranje stijl hangt daaraan)", async () => {
    wrapper = mount(HomeView);
    const button = wrapper.get(ACCOUNT_BUTTON);
    expect(button.attributes("aria-expanded")).toBe("false");

    await button.trigger("click");
    expect(button.attributes("aria-expanded")).toBe("true");
    expect(button.attributes("aria-controls")).toBe("account-panel");
  });

  it("sluit het menu weer bij een tweede klik op de accountknop", async () => {
    wrapper = mount(HomeView);
    const button = wrapper.get(ACCOUNT_BUTTON);
    await button.trigger("click");
    expect(button.attributes("aria-expanded")).toBe("true");
    await button.trigger("click");
    expect(button.attributes("aria-expanded")).toBe("false");
    expect(wrapper.get("#account-panel").attributes("hidden")).toBeDefined();
  });
});

describe("HomeView — Android-terugknop (AGENTS.md §8.13)", () => {
  let wrapper: VueWrapper | undefined;
  afterEach(() => wrapper?.unmount());

  it("sluit eerst het open accountmenu; daarna laat hij het door", async () => {
    wrapper = mount(HomeView);
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");

    expect(handleBack()).toBe(true);
    await wrapper.vm.$nextTick();
    expect(wrapper.get("#account-panel").attributes("hidden")).toBeDefined();

    // Niets meer open → niet afgehandeld (App minimaliseert dan de app).
    expect(handleBack()).toBe(false);
  });

  it("meldt zich af bij unmount", () => {
    wrapper = mount(HomeView);
    wrapper.unmount();
    wrapper = undefined;
    expect(handleBack()).toBe(false);
  });
});

describe("HomeView — slepen met zwevende kopie (AGENTS.md §8.15)", () => {
  const { lists } = useLists();
  let wrapper: VueWrapper | undefined;
  afterEach(() => {
    wrapper?.unmount();
    lists.value = [];
  });

  function pointer(type: string, y: number): Event {
    const event = new MouseEvent(type, {
      clientY: y,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, "pointerId", { value: 1 });
    return event;
  }

  it("toont een kopie van de kaart; het origineel blijft als placeholder; ESC breekt af", async () => {
    lists.value = [createList("Boodschappen"), createList("Klussen")];
    wrapper = mount(HomeView, { attachTo: document.body });

    const handle = wrapper.get("[data-drag-handle]").element;
    handle.dispatchEvent(pointer("pointerdown", 0));
    window.dispatchEvent(pointer("pointermove", 80));
    await wrapper.vm.$nextTick();

    const copy = document.querySelector("[data-drag-ghost] article");
    expect(copy?.textContent).toContain("Boodschappen");
    expect(copy?.hasAttribute("data-drag-id")).toBe(false);
    expect(
      wrapper.findAll("[data-drag-id]")[0]?.attributes("data-dragging"),
    ).toBeDefined();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await wrapper.vm.$nextTick();
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    expect(
      wrapper.findAll("[data-drag-id]")[0]?.attributes("data-dragging"),
    ).toBeUndefined();
  });
});

describe("HomeView — plek van de sync-pill (AGENTS.md §7.4)", () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    AUTH.user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
  });

  afterEach(() => {
    wrapper?.unmount();
    AUTH.user.value = null;
  });

  it("zet de pill rechts in de rij van de oranje streep, niet naast de titel (LST-0041)", () => {
    wrapper = mount(HomeView);
    const titleRow = wrapper.get('[data-testid="title-row"]');
    const ruleRow = wrapper.get('[data-testid="rule-row"]');

    expect(titleRow.find('[data-testid="sync-dot"]').exists()).toBe(false);
    expect(titleRow.get("h1").text()).toBe("Mijn lijstjes");
    expect(titleRow.find(ACCOUNT_BUTTON).exists()).toBe(true);
    expect(ruleRow.find('[data-testid="sync-dot"]').exists()).toBe(true);
    expect(ruleRow.find('[data-testid="home-rule"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain("OVERZICHT");
  });
});

const TODO = useTodoLists();
const todoList = (id: string, title = id): TodoList => ({
  id,
  title,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
});

describe("HomeView — secties Lijstjes en Taken (LST-0041)", () => {
  const L = useLists();
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    AUTH.user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
    TODO.todoLists.value = [todoList("L1")];
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    L.activeSection.value = "lists";
    L.activeListId.value = null;
    AUTH.user.value = null;
    TODO.todoLists.value = [];
  });

  const toggle = () => wrapper!.get('[data-testid="section-toggle"]');
  const panel = (name: string) => wrapper!.get(`#section-panel-${name}`);

  it("op Lijstjes: titel 'Mijn lijstjes', knop 'Mijn taken' naast de oranje streep", () => {
    wrapper = mount(HomeView);
    const titleRow = wrapper.get('[data-testid="title-row"]');
    const ruleRow = wrapper.get('[data-testid="rule-row"]');
    expect(titleRow.get("h1").text()).toBe("Mijn lijstjes");
    expect(titleRow.find('[data-testid="section-toggle"]').exists()).toBe(
      false,
    );
    expect(ruleRow.find('[data-testid="section-toggle"]').exists()).toBe(true);
    expect(toggle().text()).toBe("Mijn taken");
    expect(toggle().attributes("aria-label")).toBe("Naar Mijn taken");
    expect(toggle().attributes("type")).toBe("button");
  });

  it("de knop wisselt titel, knop en zichtbaar paneel", async () => {
    wrapper = mount(HomeView, { attachTo: document.body });
    expect(panel("lists").isVisible()).toBe(true);
    expect(panel("tasks").isVisible()).toBe(false);

    await toggle().trigger("click");
    expect(L.activeSection.value).toBe("tasks");
    expect(wrapper.get("h1").text()).toBe("Mijn taken");
    expect(toggle().text()).toBe("Mijn lijstjes");
    expect(toggle().attributes("aria-label")).toBe("Naar Mijn lijstjes");
    expect(panel("lists").isVisible()).toBe(false);
    expect(panel("tasks").isVisible()).toBe(true);
    expect(panel("tasks").find("[data-testid=day-header]").exists()).toBe(true);
    // De kop zegt welke sectie er staat (minder ruimte boven `< Vandaag`).
    expect(wrapper.get("header").attributes("data-section")).toBe("tasks");

    await toggle().trigger("click");
    expect(L.activeSection.value).toBe("lists");
    expect(wrapper.get("h1").text()).toBe("Mijn lijstjes");
  });

  it("terugknop op Taken: eerst de Taken-toestand, dan naar Lijstjes, dan niets", async () => {
    wrapper = mount(HomeView);
    await toggle().trigger("click");
    await wrapper.get('button[aria-label="Volgende dag"]').trigger("click");

    expect(handleBack()).toBe(true); // andere dag → vandaag
    await wrapper.vm.$nextTick();
    expect(L.activeSection.value).toBe("tasks");
    expect(
      wrapper.get("[data-testid=day-today]").attributes("aria-hidden"),
    ).toBe("true");

    expect(handleBack()).toBe(true); // Taken → Lijstjes
    await wrapper.vm.$nextTick();
    expect(L.activeSection.value).toBe("lists");

    expect(handleBack()).toBe(false); // overzicht → minimaliseren
  });

  it("het accountmenu gaat vóór de Taken-toestand", async () => {
    wrapper = mount(HomeView);
    await toggle().trigger("click");
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");
    expect(handleBack()).toBe(true);
    await wrapper.vm.$nextTick();
    expect(wrapper.get("#account-panel").attributes("hidden")).toBeDefined();
    expect(L.activeSection.value).toBe("tasks");
  });

  it("met een open lijst laat HomeView de terugknop door", async () => {
    wrapper = mount(HomeView);
    L.activeSection.value = "tasks";
    L.activeListId.value = "iets";
    await wrapper.vm.$nextTick();
    expect(handleBack()).toBe(false);
    expect(L.activeSection.value).toBe("tasks");
  });
});

describe("HomeView — tijdelijke brug naar de eerste takenlijst (LST-0050 → LST-0051)", () => {
  const L = useLists();
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    AUTH.user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
    L.activeSection.value = "tasks";
    TODO.todoListsKnown.value = true;
    todoListMocks.createTodoList.mockReset().mockImplementation((title) => {
      TODO.todoLists.value = [todoList("NEW", title)];
      return { ok: true, id: "NEW" };
    });
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    L.activeSection.value = "lists";
    AUTH.user.value = null;
    TODO.todoLists.value = [];
    TODO.todoListsKnown.value = false;
  });

  it("zolang de lijsten niet bekend zijn (leeg apparaat, nog geen sync): geen maak-knop", () => {
    TODO.todoListsKnown.value = false;
    wrapper = mount(HomeView);
    const empty = wrapper.get("[data-testid=todo-lists-empty]");
    expect(empty.text()).toBe("Takenlijsten ophalen…");
    expect(empty.find("button").exists()).toBe(false);
  });

  it("zonder takenlijst: 'Nog geen takenlijst.' en een knop die de lijst 'Taken' maakt", async () => {
    wrapper = mount(HomeView);
    const empty = wrapper.get("[data-testid=todo-lists-empty]");
    expect(empty.text()).toContain("Nog geen takenlijst.");
    expect(wrapper.find("[data-testid=day-header]").exists()).toBe(false);

    await empty.get("button").trigger("click");

    expect(todoListMocks.createTodoList).toHaveBeenCalledWith("Taken");
    expect(wrapper.find("[data-testid=todo-lists-empty]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=day-header]").exists()).toBe(true);
  });

  it("met takenlijsten: de dagweergave van de eerste", () => {
    TODO.todoLists.value = [todoList("A"), todoList("B")];
    wrapper = mount(HomeView);
    const section = wrapper.getComponent({ name: "TasksSection" });
    expect(section.props("todoListId")).toBe("A");
  });

  it("zonder takenlijst gaat de terugknop gewoon naar Lijstjes", () => {
    wrapper = mount(HomeView);
    expect(handleBack()).toBe(true);
    expect(L.activeSection.value).toBe("lists");
  });
});
