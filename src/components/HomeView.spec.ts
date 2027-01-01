import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import type { User } from "@supabase/supabase-js";

import type { TodoList } from "../types/app";

import HomeView from "./HomeView.vue";
import IconPlus from "./icons/IconPlus.vue";
import { stubDialog } from "../lib/testing/dialogStub";
import { useAuth } from "../composables/useAuth";
import { handleBack } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { startTheme, useTheme } from "../composables/useTheme";
import { THEME_STORAGE_KEY } from "../lib/theme";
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
      "Weergave",
      "LichtDonkerSysteem",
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

describe("HomeView — Weergave in het menu (LST-0053)", () => {
  let wrapper: VueWrapper | undefined;
  let stopTheme: (() => void) | null = null;

  beforeEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    stopTheme = startTheme();
  });

  afterEach(() => {
    wrapper?.unmount();
    stopTheme?.();
    useTheme().setThemePreference("system");
    localStorage.removeItem(THEME_STORAGE_KEY);
    delete document.documentElement.dataset.theme;
  });

  const group = () => wrapper!.get('#account-panel [role="radiogroup"]');
  const checked = () =>
    group()
      .findAll('[role="radio"][aria-checked="true"]')
      .map((radio) => radio.text());

  it("toont Licht / Donker / Systeem, standaard Systeem", async () => {
    wrapper = mount(HomeView);
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");
    expect(group().attributes("aria-label")).toBe("Weergave");
    expect(
      group()
        .findAll('[role="radio"]')
        .map((r) => r.text()),
    ).toEqual(["Licht", "Donker", "Systeem"]);
    expect(checked()).toEqual(["Systeem"]);
  });

  it("een keuze zet het thema meteen, onthoudt het per toestel en laat het menu open", async () => {
    wrapper = mount(HomeView, { attachTo: document.body });
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");
    await group().get('[data-value="dark"]').trigger("click");

    expect(checked()).toEqual(["Donker"]);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(wrapper.get(ACCOUNT_BUTTON).attributes("aria-expanded")).toBe(
      "true",
    );

    await group().get('[data-value="light"]').trigger("click");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("toont de onthouden keuze van dit toestel", async () => {
    stopTheme?.();
    localStorage.setItem(THEME_STORAGE_KEY, "light");
    stopTheme = startTheme();
    wrapper = mount(HomeView);
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");
    expect(checked()).toEqual(["Licht"]);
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
    // Taken toont het takenoverzicht: kaarten, geen dagweergave (LST-0051).
    expect(
      panel("tasks")
        .find('article[aria-label="Takenlijst L1 openen"]')
        .exists(),
    ).toBe(true);
    expect(panel("tasks").find("[data-testid=day-header]").exists()).toBe(
      false,
    );
    expect(wrapper.get("header").attributes("data-section")).toBe("tasks");

    await toggle().trigger("click");
    expect(L.activeSection.value).toBe("lists");
    expect(wrapper.get("h1").text()).toBe("Mijn lijstjes");
  });

  it("terugknop op het takenoverzicht: naar Lijstjes, dan niets", async () => {
    wrapper = mount(HomeView);
    await toggle().trigger("click");

    expect(handleBack()).toBe(true); // Taken → Lijstjes
    await wrapper.vm.$nextTick();
    expect(L.activeSection.value).toBe("lists");

    expect(handleBack()).toBe(false); // overzicht → minimaliseren
  });

  it("het accountmenu gaat vóór Taken → Lijstjes", async () => {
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

  it("met een open takenlijst laat HomeView de terugknop door (LST-0051)", async () => {
    wrapper = mount(HomeView);
    L.setActiveTodoList("L1");
    await wrapper.vm.$nextTick();
    expect(handleBack()).toBe(false);
    expect(L.activeTodoListId.value).toBe("L1");
  });
});

describe("HomeView — de koppeling onder het overzicht (LST-0052, §8.8)", () => {
  const L = useLists();
  let wrapper: VueWrapper | undefined;
  let restore: () => void;

  beforeEach(() => {
    restore = stubDialog();
    AUTH.user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
    TODO.todoListsKnown.value = true;
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    restore();
    L.setActiveSection("lists");
    L.lists.value = [];
    L.listsKnown.value = false;
    TODO.todoLists.value = [];
    AUTH.user.value = null;
    TODO.todoListsKnown.value = false;
  });

  function openDialogs() {
    return wrapper!
      .findAll("dialog")
      .filter((d) => d.attributes("open") !== undefined);
  }

  it("het menu heeft geen aanmaakkoppeling meer", async () => {
    L.lists.value = [createList("Boodschappen")];
    wrapper = mount(HomeView, { attachTo: document.body });
    expect(
      wrapper.find('#account-panel [data-testid="new-list"]').exists(),
    ).toBe(false);
  });

  it("op Taken: 'Nieuwe takenlijst' staat onder de kaarten en opent de dialoog", async () => {
    L.setActiveSection("tasks");
    TODO.todoLists.value = [todoList("L1")];
    wrapper = mount(HomeView, { attachTo: document.body });
    const item = wrapper.get('#section-panel-tasks [data-testid="new-list"]');
    expect(item.text()).toBe("Nieuwe takenlijst");
    expect(item.find("svg[aria-hidden=true]").exists()).toBe(true);
    expect(item.attributes("type")).toBe("button");
    await item.trigger("click");
    await nextTick();
    const dialogs = openDialogs();
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0]!.text()).toContain("Hoe heet de takenlijst?");
  });

  it("op Lijstjes: 'Nieuw lijstje' staat onder de kaarten en opent de dialoog", async () => {
    L.lists.value = [createList("Boodschappen")];
    wrapper = mount(HomeView, { attachTo: document.body });
    const item = wrapper.get('#section-panel-lists [data-testid="new-list"]');
    expect(item.text()).toBe("Nieuw lijstje");
    expect(item.find("svg[aria-hidden=true]").exists()).toBe(true);
    await item.trigger("click");
    await nextTick();
    expect(openDialogs()[0]!.text()).toContain("Hoe heet het lijstje?");
  });

  it("zonder kaarten is alleen de knop van de lege staat er, geen tweede koppeling", () => {
    L.listsKnown.value = true;
    wrapper = mount(HomeView, { attachTo: document.body });
    expect(wrapper.findAll('[data-testid="new-list"]')).toHaveLength(0);
    expect(wrapper.text()).toContain("Maak een lijstje");
    expect(wrapper.text()).toContain("Maak een takenlijst");
    // De plus in het rondje van beide lege staten (LST-0112).
    expect(wrapper.findAllComponents(IconPlus)).toHaveLength(2);
  });
});

describe("HomeView — lijstjes laden (LST-0060)", () => {
  const L = useLists();
  let wrapper: VueWrapper | undefined;
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    L.lists.value = [];
    L.listsKnown.value = false;
  });

  it("leeg apparaat vóór de eerste sync: geen lege staat, wel 'Lijstjes ophalen…'", () => {
    L.listsKnown.value = false;
    wrapper = mount(HomeView);
    const panel = wrapper.get("#section-panel-lists");
    expect(panel.text()).not.toContain("Nog geen lijstjes");
    expect(panel.get('[data-testid="lists-loading"]').text()).toBe(
      "Lijstjes ophalen…",
    );
  });

  it("leeg en bekend: de lege staat, zonder laadtekst", () => {
    L.listsKnown.value = true;
    wrapper = mount(HomeView);
    const panel = wrapper.get("#section-panel-lists");
    expect(panel.text()).toContain("Nog geen lijstjes");
    expect(panel.find('[data-testid="lists-loading"]').exists()).toBe(false);
  });
});
