import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

const mocks = vi.hoisted(() => ({
  onAuthStateChange: vi.fn(),
  getSession: vi.fn(),
  binders: [] as ((userId: string | null) => void)[],
}));

vi.mock("./lib/supabase", () => ({
  supabase: {
    auth: {
      onAuthStateChange: mocks.onAuthStateChange,
      getSession: mocks.getSession,
      signOut: vi.fn(),
    },
  },
  isSupabaseConfigured: true,
  storedUser: () => null,
  endSession: vi.fn(() => Promise.resolve(false)),
}));
// Geen echte sync; `bindSyncUser` geeft de gebruiker wel door, zoals het origineel.
vi.mock("./composables/useSync", () => ({
  markDirty: vi.fn(),
  registerPuller: vi.fn(),
  syncWithServer: vi.fn(() => Promise.resolve()),
  syncWithServerIfStale: vi.fn(() => Promise.resolve()),
  bindSyncUser: (userId: string | null) => {
    for (const bind of mocks.binders) bind(userId);
  },
  flushNow: vi.fn(() => Promise.resolve(true)),
  resumeSync: vi.fn(() => Promise.resolve()),
  flushBeforeSignOut: vi.fn(() => Promise.resolve(true)),
  onSyncUserChange: (bind: (userId: string | null) => void) => {
    mocks.binders.push(bind);
  },
  getSyncUser: () => null,
}));

import App from "./App.vue";
import ConfirmDeleteDialog from "./components/ConfirmDeleteDialog.vue";
import { useAuth } from "./composables/useAuth";
import { SUPPRESS_CLICK_MS } from "./composables/useDragMove";
import { useLists } from "./composables/useLists";
import { useTasks } from "./composables/useTasks";
import { useTodoLists } from "./composables/useTodoLists";
import { loadLists, loadQueue, loadTaskQueue } from "./lib/storage";
import { stubDialog } from "./lib/testing/dialogStub";

/**
 * Volle opslag op het hele scherm (LST-0071, AGENTS.md §7.5): de echte
 * pagina's onder de echte `App.vue`. Alleen auth en sync zijn nagebootst.
 */
const FULL = "Opslag op dit apparaat is vol. Je wijziging is niet bewaard.";
const BANNER_MS = 5000;
const USER = "user-a";
const QUEUES = /queue/;

const STUBS = { PullToRefresh: true, SplashView: true, SyncIndicator: true };

/** jsdom kent geen `PointerEvent`; een MouseEvent met `pointerId` volstaat. */
function pointer(type: string, y: number): MouseEvent {
  const event = new MouseEvent(type, {
    clientX: 10,
    clientY: y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event;
}

describe("App: volle opslag (LST-0071)", () => {
  let wrapper: VueWrapper;
  let restoreDialog: () => void;
  /** Keys waarvoor de opslag vol is. */
  let fullFor: RegExp | null = null;
  /** De fout die de opslag dan geeft. */
  let failure: () => unknown;
  /** Fouten die de app niet zelf afhandelt. */
  const unhandled = vi.fn();
  const realElementFromPoint = document.elementFromPoint;

  const LISTS = useLists();
  const TASKS = useTasks();
  const TODO = useTodoLists();
  const AUTH = useAuth();

  let listId = "";
  let todoListId = "";

  function ok(result: { ok: boolean; id?: string }): string {
    if (!result.ok || !result.id) throw new Error("opzet mislukt");
    return result.id;
  }

  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    restoreDialog = stubDialog();
    unhandled.mockReset();
    fullFor = null;
    failure = () => new DOMException("vol", "QuotaExceededError");
    localStorage.clear();
    const realSetItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (fullFor?.test(key)) throw failure();
      realSetItem.call(this, key, value);
    });
    mocks.getSession.mockResolvedValue({
      data: { session: null },
      error: null,
    });
    AUTH.user.value = null;
    LISTS.reset();

    wrapper = mount(App, {
      attachTo: document.body,
      global: { stubs: STUBS, config: { errorHandler: unhandled } },
    });
    await flushPromises();
    const emit = mocks.onAuthStateChange.mock.calls.at(-1)?.[0] as (
      event: string,
      session: unknown,
    ) => void;
    emit("SIGNED_IN", { user: { id: USER } });
    await flushPromises();
    vi.advanceTimersByTime(500); // minimumtoonduur van het laadscherm
    await flushPromises();

    listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    LISTS.addItem(listId, "Brood");
    LISTS.createNewList("Vakantie");
    todoListId = ok(TODO.createTodoList("Huis"));
    TODO.createTodoList("Tuin");
    ok(TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null }));
    ok(TASKS.addTask({ todoListId, name: "Stoep", plannedDate: null }));
    await nextTick();
  });

  afterEach(() => {
    fullFor = null;
    wrapper.unmount();
    restoreDialog();
    AUTH.user.value = null;
    LISTS.reset();
    document.elementFromPoint = realElementFromPoint;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const banner = () => wrapper.find('[data-testid="storage-banner"]');
  /** De meldingen bij een veld: elke `role="alert"` behalve de balk. */
  const lines = (): string[] =>
    wrapper
      .findAll('[role="alert"]:not([data-testid="storage-banner"])')
      .map((line) => line.text());
  const button = (label: string) =>
    wrapper.get(`button[aria-label="${label}"]`);
  const field = (label: string) => wrapper.get(`input[aria-label="${label}"]`);
  const value = (label: string): string =>
    (field(label).element as HTMLInputElement).value;
  const items = (): string[] =>
    LISTS.lists.value.find((l) => l.id === listId)?.items.map((i) => i.text) ??
    [];

  function expectOnlyBanner(): void {
    expect(banner().exists()).toBe(true);
    expect(banner().text()).toBe(FULL);
    expect(banner().attributes("role")).toBe("alert");
    expect(lines()).toEqual([]);
    expect(unhandled).not.toHaveBeenCalled();
  }

  function expectOnlyLine(): void {
    expect(lines()).toEqual([FULL]);
    expect(banner().exists()).toBe(false);
    expect(unhandled).not.toHaveBeenCalled();
  }

  async function openList(): Promise<void> {
    LISTS.setActiveList(listId);
    await nextTick();
  }

  async function openTodoList(): Promise<void> {
    LISTS.setActiveTodoList(todoListId);
    await nextTick();
  }

  /** Sleept `from` naar de onderste helft van `to` en laat los. */
  async function drag(from: Element, to: Element): Promise<void> {
    document.elementFromPoint = () => to;
    from
      .querySelector("[data-drag-handle]")
      ?.dispatchEvent(pointer("pointerdown", 0));
    window.dispatchEvent(pointer("pointermove", 40));
    window.dispatchEvent(pointer("pointerup", 40));
    await nextTick();
    vi.advanceTimersByTime(SUPPRESS_CLICK_MS + 1);
  }

  describe("een wijziging zonder veld toont 5 seconden de rode balk", () => {
    it("een item afvinken", async () => {
      await openList();
      fullFor = QUEUES;

      await button("Item afvinken").trigger("click");

      expectOnlyBanner();
      expect(LISTS.currentList()?.items.some((i) => i.done)).toBe(false);
      vi.advanceTimersByTime(BANNER_MS - 1);
      await nextTick();
      expect(banner().exists()).toBe(true);
      vi.advanceTimersByTime(1);
      await nextTick();
      expect(banner().exists()).toBe(false);
    });

    it("een tweede wijziging laat de balk weer 5 seconden staan", async () => {
      await openList();
      fullFor = QUEUES;
      await button("Item afvinken").trigger("click");
      vi.advanceTimersByTime(BANNER_MS - 1000);

      await button("Item afvinken").trigger("click");
      vi.advanceTimersByTime(BANNER_MS - 1);
      await nextTick();

      expectOnlyBanner();
    });

    it("een item verwijderen", async () => {
      await openList();
      fullFor = QUEUES;

      await button("Item verwijderen: Melk").trigger("click");
      expect(banner().exists()).toBe(false); // alleen gewapend
      await button("Bevestigen: item verwijderen: Melk").trigger("click");

      expectOnlyBanner();
      expect(items()).toContain("Melk");
    });

    it("afgevinkte items verwijderen", async () => {
      await openList();
      await button("Item afvinken").trigger("click");
      fullFor = QUEUES;

      await wrapper.get('[data-testid="clear-completed"]').trigger("click");
      await wrapper.get('[data-testid="clear-completed"]').trigger("click");

      expectOnlyBanner();
      expect(items()).toHaveLength(2);
    });

    it("een item slepen", async () => {
      await openList();
      const before = items();
      const rows = wrapper.findAll("li[data-drag-id]");
      fullFor = QUEUES;

      await drag(rows[0]!.element, rows[1]!.element);

      expectOnlyBanner();
      expect(items()).toEqual(before);
    });

    it("een lijstje slepen", async () => {
      const before = LISTS.lists.value.map((l) => l.id);
      const cards = before.map((id) => wrapper.get(`[data-drag-id="${id}"]`));
      fullFor = QUEUES;

      await drag(cards[0]!.element, cards[1]!.element);

      expectOnlyBanner();
      expect(LISTS.lists.value.map((l) => l.id)).toEqual(before);
    });

    it.each([
      ["lijstje", "Lijstje Boodschappen verwijderen"],
      ["takenlijst", "Takenlijst Huis verwijderen"],
    ])(
      "een %s verwijderen: de dialoog sluit en de lijst blijft",
      async (_, label) => {
        fullFor = QUEUES;

        await button(label).trigger("click");
        wrapper.getComponent(ConfirmDeleteDialog).vm.$emit("confirm");
        await nextTick();

        expectOnlyBanner();
        expect(wrapper.findComponent(ConfirmDeleteDialog).exists()).toBe(false);
        expect(LISTS.lists.value).toHaveLength(2);
        expect(TODO.todoLists.value).toHaveLength(2);
      },
    );

    it("een taak afvinken, verwijderen en slepen", async () => {
      await openTodoList();
      const before = TASKS.tasks.value.map((t) => t.id);
      fullFor = QUEUES;

      await button("Taak afvinken").trigger("click");
      expectOnlyBanner();
      vi.advanceTimersByTime(BANNER_MS);
      await nextTick();

      await button("Taak verwijderen: Ramen").trigger("click");
      expect(banner().exists()).toBe(false);
      await button("Bevestigen: taak verwijderen: Ramen").trigger("click");
      expectOnlyBanner();
      vi.advanceTimersByTime(BANNER_MS);
      await nextTick();
      expect(banner().exists()).toBe(false);

      const rows = wrapper.findAll("li[data-drag-id]");
      await drag(rows[0]!.element, rows[1]!.element);
      expectOnlyBanner();
      expect(TASKS.tasks.value.map((t) => t.id)).toEqual(before);
      expect(TASKS.tasks.value.every((t) => !t.completedAt)).toBe(true);
    });
  });

  describe("een wijziging in een veld toont de rode lijn onder dat veld", () => {
    it("een item toevoegen", async () => {
      await openList();
      fullFor = QUEUES;
      const add = "Nieuw item toevoegen";
      await field(add).setValue("Kaas");

      await field(add).element.closest("form")!.requestSubmit();
      await nextTick();

      expectOnlyLine();
      expect(value(add)).toBe("Kaas");
      expect(field(add).attributes("aria-invalid")).toBe("true");
      expect(items()).not.toContain("Kaas");

      await field(add).setValue("Kaas!");
      expect(lines()).toEqual([]);
    });

    it("een item hernoemen", async () => {
      await openList();
      await button("Item aanpassen").trigger("click");
      fullFor = QUEUES;
      const [first] = items();
      const edit = `Pas item aan: ${first}`;
      await field(edit).setValue("Havermelk");

      await field(edit).trigger("keydown", { key: "Enter" });

      expectOnlyLine();
      expect(value(edit)).toBe("Havermelk");
      expect(items()[0]).toBe(first);

      await field(edit).setValue("Haver");
      expect(lines()).toEqual([]);

      fullFor = null; // er is weer ruimte
      await field(edit).trigger("keydown", { key: "Enter" });
      expect(items()[0]).toBe("Haver");
      expect(lines()).toEqual([]);
    });

    it("een item: lukt het opnieuw zonder te typen, dan volgt geen balk meer", async () => {
      await openList();
      const [first] = items();
      const edit = `Pas item aan: ${first}`;
      await button("Item aanpassen").trigger("click");
      fullFor = QUEUES;
      await field(edit).setValue("Havermelk");
      await field(edit).trigger("blur");
      expectOnlyLine();

      fullFor = null;
      await field(edit).trigger("blur");
      expect(items()[0]).toBe("Havermelk");
      await wrapper
        .findAll('button[aria-label="Item aanpassen"]')[1]!
        .trigger("click");

      expect(banner().exists()).toBe(false);
      expect(lines()).toEqual([]);
    });

    it("een item openen en ongewijzigd verlaten: geen melding", async () => {
      await openList();
      const [first] = items();
      await button("Item aanpassen").trigger("click");
      fullFor = QUEUES;

      await field(`Pas item aan: ${first}`).trigger("blur");

      expect(lines()).toEqual([]);
      expect(banner().exists()).toBe(false);
      expect(
        wrapper.find(`[aria-label="Pas item aan: ${first}"]`).exists(),
      ).toBe(false);
    });

    it.each([
      ["lijstje", "Naam van het lijstje", openList],
      ["takenlijst", "Naam van de takenlijst", openTodoList],
    ])("de naam van een %s", async (_, label, open) => {
      await open();
      const title = () =>
        wrapper.get(`[data-testid="title-row"] input[aria-label="${label}"]`);
      fullFor = QUEUES;

      await title().setValue("Nieuwe naam");
      await title().trigger("change");

      expectOnlyLine();
      expect((title().element as HTMLInputElement).value).toBe("Nieuwe naam");

      await title().setValue("Nieuwe");
      expect(lines()).toEqual([]);
    });

    it.each([
      ["lijstje", "lists", "Naam van het lijstje"],
      ["takenlijst", "tasks", "Naam van de takenlijst"],
    ])("een nieuw(e) %s: de dialoog blijft open", async (_, section, label) => {
      const panel = wrapper.get(`#section-panel-${section}`);
      const open = panel
        .findAll("button")
        .find((b) => b.text().startsWith("+ Nieuw"));
      await open!.trigger("click");
      fullFor = QUEUES;
      const input = panel.get(`dialog input[aria-label="${label}"]`);
      await input.setValue("Werk");

      await panel.get("dialog form").trigger("submit");

      expectOnlyLine();
      expect((input.element as HTMLInputElement).value).toBe("Werk");
      expect(panel.get("dialog").attributes("open")).toBeDefined();

      await input.setValue("Werk 2");
      expect(lines()).toEqual([]);
    });

    it("een taak toevoegen", async () => {
      await openTodoList();
      const add = wrapper.get('[data-testid="task-add-open"]');
      await add.trigger("click");
      fullFor = QUEUES;
      const input = wrapper.get('input[placeholder="Wat moet er gebeuren?"]');
      await input.setValue("Dweilen");

      await input.element.closest("form")!.requestSubmit();
      await nextTick();

      expectOnlyLine();
      expect((input.element as HTMLInputElement).value).toBe("Dweilen");

      await input.setValue("Dweil");
      expect(lines()).toEqual([]);
    });

    it("de taakdetails", async () => {
      await openTodoList();
      await wrapper.get('[data-testid="task-edit"]').trigger("click");
      fullFor = QUEUES;
      const name = wrapper.get('[data-testid="detail-name"]');
      await name.setValue("Ramen lappen");

      await wrapper.get("dialog[open] form").trigger("submit");

      expectOnlyLine();
      expect((name.element as HTMLInputElement).value).toBe("Ramen lappen");
      expect(TASKS.tasks.value.map((t) => t.name)).not.toContain(
        "Ramen lappen",
      );

      await name.setValue("Ramen");
      expect(lines()).toEqual([]);
    });
  });

  describe("de pagina sluit terwijl de lijn van een naamveld er staat", () => {
    it("een item: de balk neemt het over", async () => {
      await openList();
      await button("Item aanpassen").trigger("click");
      fullFor = QUEUES;
      const edit = `Pas item aan: ${items()[0]}`;
      await field(edit).setValue("Havermelk");
      await field(edit).trigger("blur");
      expectOnlyLine();

      LISTS.setActiveList(null);
      await nextTick();
      await nextTick();

      expectOnlyBanner();
    });

    it.each([
      ["lijstje", openList, () => LISTS.setActiveList(null)],
      ["takenlijst", openTodoList, () => LISTS.setActiveTodoList(null)],
    ])("de naam van een %s: de balk neemt het over", async (_, open, close) => {
      await open();
      fullFor = QUEUES;
      const title = wrapper.get('[data-testid="title-row"] input[aria-label]');
      await title.setValue("Nieuwe naam");
      await title.trigger("change");
      expectOnlyLine();

      close();
      await nextTick();
      await nextTick();

      expectOnlyBanner();
    });

    it("een ander item aanpassen: de balk neemt het over", async () => {
      await openList();
      const [first, second] = items();
      const pencils = wrapper.findAll('button[aria-label="Item aanpassen"]');
      await pencils[0]!.trigger("click");
      fullFor = QUEUES;
      await field(`Pas item aan: ${first}`).setValue("Havermelk");
      await field(`Pas item aan: ${first}`).trigger("blur");

      // Nog eens op hetzelfde potlood: de getypte tekst blijft staan.
      await pencils[0]!.trigger("click");
      expectOnlyLine();
      expect(value(`Pas item aan: ${first}`)).toBe("Havermelk");

      await pencils[1]!.trigger("click");
      expectOnlyBanner();
      expect(value(`Pas item aan: ${second}`)).toBe(second);
    });

    it("Esc in een item annuleert: geen melding", async () => {
      await openList();
      await button("Item aanpassen").trigger("click");
      fullFor = QUEUES;
      const edit = `Pas item aan: ${items()[0]}`;
      await field(edit).setValue("Havermelk");
      await field(edit).trigger("keydown", { key: "Enter" });
      expectOnlyLine();

      await field(edit).trigger("keydown", { key: "Escape" });

      expect(lines()).toEqual([]);
      expect(banner().exists()).toBe(false);
    });
  });

  describe("alleen de wachtrij telt", () => {
    it("wachtrij gelukt, lokale kopie vol: de wijziging staat op het scherm en gaat mee", async () => {
      const lists = loadLists(USER);
      await openList();
      fullFor = /:(data|view|tasks|todo-lists):/;

      await button("Item afvinken").trigger("click");
      LISTS.addItem(listId, "Kaas");
      await nextTick();

      expect(LISTS.currentList()?.items.some((i) => i.done)).toBe(true);
      expect(wrapper.text()).toContain("Kaas");
      expect(
        loadQueue(USER)
          .map((e) => e.type)
          .slice(-2),
      ).toEqual(["item.update", "item.create"]);
      expect(loadLists(USER)).toEqual(lists); // de kopie bleef oud
      expect(banner().exists()).toBe(false);
      expect(lines()).toEqual([]);
      expect(unhandled).not.toHaveBeenCalled();
    });

    it("ook voor een taak en een takenlijst", async () => {
      await openTodoList();
      fullFor = /:(data|view|tasks|todo-lists):/;

      await button("Taak afvinken").trigger("click");
      const result = TODO.createTodoList("Werk");
      await nextTick();

      expect(result.ok).toBe(true);
      expect(TASKS.tasks.value.some((t) => t.completedAt)).toBe(true);
      expect(loadTaskQueue(USER).slice(-2)).toHaveLength(2);
      expect(banner().exists()).toBe(false);
      expect(unhandled).not.toHaveBeenCalled();
    });
  });

  it("de rode balk gaat voor de groene: nooit twee tegelijk", async () => {
    AUTH.setJustVerified(true);
    await openList();
    expect(wrapper.get('[data-tone="success"]').text()).toBe(
      "Je account is bevestigd.",
    );
    fullFor = QUEUES;

    await button("Item afvinken").trigger("click");

    expectOnlyBanner();
    expect(wrapper.find('[data-tone="success"]').exists()).toBe(false);
    AUTH.setJustVerified(false);
  });

  it("een andere fout komt ongewijzigd naar buiten, zonder melding", async () => {
    const other = new Error("kapot");
    failure = () => other;
    await openList();
    fullFor = QUEUES;

    await button("Item afvinken").trigger("click");

    expect(unhandled.mock.calls.map(([error]) => error)).toEqual([other]);
    expect(banner().exists()).toBe(false);
    expect(lines()).toEqual([]);
  });
});
