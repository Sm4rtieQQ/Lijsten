import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref, type Ref } from "vue";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  tasks: null as unknown as Ref<Task[]>,
  tasksKnown: null as unknown as Ref<boolean>,
  olderDays: null as unknown as Ref<Record<string, Task[]>>,
  today: null as unknown as Ref<string>,
  addTask: vi.fn(),
  toggleTask: vi.fn(),
  deleteTask: vi.fn(),
  updateTask: vi.fn(),
  loadTasksForDay: vi.fn(),
  stopClock: vi.fn(),
  startClock: vi.fn(),
}));

vi.mock("../composables/useTasks", () => ({
  useTasks: () => ({
    tasks: mocks.tasks,
    tasksKnown: mocks.tasksKnown,
    olderDays: mocks.olderDays,
    addTask: mocks.addTask,
    toggleTask: mocks.toggleTask,
    deleteTask: mocks.deleteTask,
    updateTask: mocks.updateTask,
    loadTasksForDay: mocks.loadTasksForDay,
  }),
}));
vi.mock("../composables/useTodoLists", () => ({
  useTodoLists: () => ({ todoLists: ref([]) }),
}));
vi.mock("../composables/useToday", () => ({
  useToday: () => ({ today: mocks.today, startClock: mocks.startClock }),
}));
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));

import { NETWORK_ERROR } from "../lib/errorMessages";
import { handleBack } from "../composables/useBackNavigation";
import TasksSection from "./TasksSection.vue";
import { stubDialog } from "../lib/testing/dialogStub";

const TODAY = "2026-12-07";
let counter = 0;
function task(overrides: Partial<Task> = {}): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    todoListId: "L",
    name: `Taak ${counter}`,
    description: null,
    plannedDate: null,
    position: counter,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}

let wrapper: VueWrapper | undefined;
function mountSection(active = true) {
  wrapper = mount(TasksSection, {
    props: { active, todoListId: "L" },
    attachTo: document.body,
  });
  return wrapper;
}
/** De dagkop als [weekdag, dag], bv. `["Maandag", "07-12"]`. */
const day = (w: VueWrapper) => [
  w.get("[data-testid=period-title]").text(),
  w.get("[data-testid=period-subtitle]").text(),
];
const dayIds = (w: VueWrapper) =>
  w
    .findAll("[data-testid=day-list] [data-task-id]")
    .map((r) => r.attributes("data-task-id"));
const unassignedIds = (w: VueWrapper) =>
  w
    .findAll("[data-testid=unassigned-list] [data-task-id]")
    .map((r) => r.attributes("data-task-id"));

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = stubDialog();
  mocks.tasks = ref([]);
  mocks.tasksKnown = ref(true);
  mocks.olderDays = ref({});
  mocks.today = ref(TODAY);
  mocks.addTask.mockReset().mockReturnValue({ ok: true, id: "new" });
  mocks.toggleTask.mockReset();
  mocks.deleteTask.mockReset();
  mocks.loadTasksForDay.mockReset().mockResolvedValue({ ok: true });
  mocks.stopClock.mockReset();
  mocks.startClock.mockReset().mockReturnValue(mocks.stopClock);
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  restoreDialog();
});

describe("TasksSection — dagkop (LST-0041)", () => {
  it("start de gedeelde klok bij mounten en stopt hem bij unmounten (§8.17)", () => {
    const w = mountSection();
    expect(mocks.startClock).toHaveBeenCalledTimes(1);
    w.unmount();
    wrapper = undefined;
    expect(mocks.stopClock).toHaveBeenCalledTimes(1);
  });

  it("toont vandaag; 'Terug naar vandaag' alleen op een andere dag, onder de datum in de dagkop (LST-0051)", async () => {
    const w = mountSection();
    const today = () => w.get("[data-testid=day-today]");
    const hidden = () =>
      today().attributes("aria-hidden") === "true" &&
      today().attributes("inert") !== undefined;
    expect(day(w)).toEqual(["Maandag", "07-12"]);
    expect(w.get("[data-testid=day-label]").attributes("aria-label")).toBe(
      "maandag 07-12",
    );
    // Op vandaag onzichtbaar en onbereikbaar, maar de knop houdt zijn plek,
    // zodat de dagkop niet verspringt.
    expect(hidden()).toBe(true);

    await w.get('button[aria-label="Vorige dag"]').trigger("click");
    expect(day(w)).toEqual(["Zondag", "06-12"]);
    expect(hidden()).toBe(false);
    expect(today().attributes("aria-hidden")).toBeUndefined();
    expect(today().text()).toBe("Terug naar vandaag");
    expect(today().find("svg").exists()).toBe(false);
    expect(today().attributes("aria-label")).toBe("Terug naar vandaag");
    // In de dagkop, onder de rij met pijlen en dag; geen eigen rij erboven.
    const header = w.get("[data-testid=day-header]").element;
    expect(header.children[0]?.getAttribute("data-testid")).toBe("day-row");
    expect(header.children[1]?.contains(today().element)).toBe(true);
    expect(
      w
        .get("[data-testid=day-header]")
        .find("[data-testid=day-today]")
        .exists(),
    ).toBe(true);
    expect(w.find("[data-testid=today-row]").exists()).toBe(false);

    await w.get('button[aria-label="Volgende dag"]').trigger("click");
    await w.get('button[aria-label="Volgende dag"]').trigger("click");
    expect(day(w)).toEqual(["Dinsdag", "08-12"]);
    await today().trigger("click");
    expect(day(w)).toEqual(["Maandag", "07-12"]);
    expect(hidden()).toBe(true);
    // De knop wordt onbereikbaar; de focus gaat naar de dagkop, niet naar <body>.
    await nextTick();
    expect(document.activeElement).toBe(
      w.get("[data-testid=day-label]").element,
    );
  });

  it("de dagkop: pijlen aan de randen, de dag in twee regels ertussen (de eigenaar, LST-0051)", () => {
    const w = mountSection();
    const children = w.get("[data-testid=day-row]").element.children;
    expect(children[0]?.getAttribute("aria-label")).toBe("Vorige dag");
    expect(children[1]?.getAttribute("data-testid")).toBe("day-label");
    expect(children[2]?.getAttribute("aria-label")).toBe("Volgende dag");
    expect(children).toHaveLength(3);
    // Eerst de weekdag, daaronder de dag.
    const label = w.get("[data-testid=day-label]").element.children;
    expect(label[0]?.getAttribute("data-testid")).toBe("period-title");
    expect(label[1]?.getAttribute("data-testid")).toBe("period-subtitle");
  });
});

describe("TasksSection — dag en Niet ingepland", () => {
  it("de dag toont zijn taken, Niet ingepland met teller de rest", () => {
    mocks.tasks.value = [
      task({ id: "a", plannedDate: TODAY }),
      task({ id: "late", plannedDate: "2026-12-04" }),
      task({ id: "undated" }),
    ];
    const w = mountSection();
    expect(dayIds(w)).toEqual(["a"]);
    expect(unassignedIds(w)).toEqual(["late", "undated"]);
    expect(w.get("[data-testid=unassigned-heading]").text()).toBe(
      "Niet ingepland (2)",
    );
    expect(
      w.get("[data-task-id=late]").attributes("data-rolled-over"),
    ).toBeDefined();
  });

  it("lege staten", () => {
    const w = mountSection();
    expect(w.get("[data-testid=day-empty]").text()).toBe("Niets gepland.");
    expect(w.get("[data-testid=unassigned-empty]").text()).toBe(
      "Alles is ingepland.",
    );
    expect(w.get("[data-testid=unassigned-heading]").text()).toBe(
      "Niet ingepland (0)",
    );
  });

  it("nog nooit opgehaald: ophalen in plaats van leeg, en geen aantal (LST-0077)", async () => {
    mocks.tasksKnown.value = false;
    const w = mountSection();
    const text = (id: string) => w.get(`[data-testid=${id}]`).text();
    const has = (id: string) => w.find(`[data-testid=${id}]`).exists();
    expect(text("day-fetching")).toBe("Taken ophalen…");
    expect(text("unassigned-fetching")).toBe("Taken ophalen…");
    expect(has("day-empty") || has("unassigned-empty")).toBe(false);
    expect(text("unassigned-heading")).toBe("Niet ingepland");

    // Hier toegevoegd: de taak staat er, nog steeds zonder aantal.
    mocks.tasks.value = [task({ id: "los" })];
    await nextTick();
    expect(unassignedIds(w)).toEqual(["los"]);
    expect(has("unassigned-fetching")).toBe(false);
    expect(text("unassigned-heading")).toBe("Niet ingepland");

    mocks.tasksKnown.value = true;
    await nextTick();
    expect(text("day-empty")).toBe("Niets gepland.");
    expect(text("unassigned-heading")).toBe("Niet ingepland (1)");
  });

  it("afvinken via het vinkje en via de naam; de naam opent niets (LST-0079)", async () => {
    mocks.tasks.value = [task({ id: "a", plannedDate: TODAY })];
    const w = mountSection();
    await w
      .get('[data-task-id=a] button[aria-label="Taak afvinken"]')
      .trigger("click");
    await w.get("[data-task-id=a] [data-testid=task-name]").trigger("click");
    expect(mocks.toggleTask.mock.calls).toEqual([["a"], ["a"]]);
    expect(w.find("dialog").exists()).toBe(false);
  });
});

describe("TasksSection — taakdetail (LST-0042)", () => {
  const dialog = (w: VueWrapper) => w.find("dialog");

  it("het potlood opent het detailvenster van die taak, uit beide blokken", async () => {
    mocks.tasks.value = [
      task({ id: "a", name: "Dagtaak", plannedDate: TODAY }),
      task({ id: "b", name: "Losse taak" }),
    ];
    const w = mountSection();
    expect(dialog(w).exists()).toBe(false);

    await w.get("[data-task-id=a] [data-testid=task-edit]").trigger("click");
    expect(dialog(w).attributes("open")).toBeDefined();
    expect(
      w.get<HTMLInputElement>("[data-testid=detail-name]").element.value,
    ).toBe("Dagtaak");

    await w.get("[data-testid=detail-cancel]").trigger("click");
    expect(dialog(w).exists()).toBe(false);

    await w.get("[data-task-id=b] [data-testid=task-edit]").trigger("click");
    expect(
      w.get<HTMLInputElement>("[data-testid=detail-name]").element.value,
    ).toBe("Losse taak");
  });

  it("de terugknop sluit het venster vóór de sectie (§8.13)", async () => {
    mocks.tasks.value = [task({ id: "a", plannedDate: TODAY })];
    const w = mountSection();
    await w.get("[data-task-id=a] [data-testid=task-edit]").trigger("click");
    await nextTick();
    await nextTick();
    expect(handleBack()).toBe(true);
    await nextTick();
    expect(dialog(w).exists()).toBe(false);
  });

  it("sluit als de taak weg is (verwijderd of door sync verhuisd)", async () => {
    mocks.tasks.value = [task({ id: "a", plannedDate: TODAY })];
    const w = mountSection();
    await w.get("[data-task-id=a] [data-testid=task-edit]").trigger("click");
    expect(dialog(w).exists()).toBe(true);

    mocks.tasks.value = [];
    await nextTick();
    expect(dialog(w).exists()).toBe(false);
  });

  it("een taak die weer opduikt opent het venster niet vanzelf", async () => {
    // Een echte browser vuurt het `close`-event van de dialoog pas ná het
    // unmounten af: dan meldt de dialoog niets meer aan de sectie.
    const proto = HTMLDialogElement.prototype;
    const syncClose = proto.close;
    proto.close = function (this: HTMLDialogElement) {
      if (!this.hasAttribute("open")) return;
      this.removeAttribute("open");
      setTimeout(() => this.dispatchEvent(new Event("close")), 0);
    };
    try {
      const a = task({ id: "a", plannedDate: TODAY });
      mocks.tasks.value = [a];
      const w = mountSection();
      await w.get("[data-task-id=a] [data-testid=task-edit]").trigger("click");
      expect(dialog(w).exists()).toBe(true);

      mocks.tasks.value = [];
      await nextTick();
      await new Promise((resolve) => setTimeout(resolve, 5));
      mocks.tasks.value = [a];
      await nextTick();
      expect(w.find("[data-task-id=a]").exists()).toBe(true);
      expect(dialog(w).exists()).toBe(false);
    } finally {
      proto.close = syncClose;
    }
  });

  it("opslaan met een andere naam laat het venster sluiten en de rij bijwerken via updateTask", async () => {
    mocks.tasks.value = [task({ id: "a", plannedDate: TODAY })];
    mocks.updateTask.mockReturnValue({ ok: true, id: "a" });
    const w = mountSection();
    await w.get("[data-task-id=a] [data-testid=task-edit]").trigger("click");
    await w.get("[data-testid=detail-name]").setValue("Anders");
    await w.get("dialog form").trigger("submit");
    expect(mocks.updateTask).toHaveBeenCalledWith("a", { name: "Anders" });
    expect(dialog(w).exists()).toBe(false);
  });
});

describe("TasksSection — toevoegen", () => {
  it("de dag-rij voegt toe aan de getoonde dag", async () => {
    const w = mountSection();
    await w.get('button[aria-label="Volgende dag"]').trigger("click");
    await w
      .get("[data-testid=day-add] [data-testid=task-add-open]")
      .trigger("click");
    const input = w.get("[data-testid=day-add] input");
    expect(input.attributes("aria-label")).toBe(
      "Nieuwe taak voor dinsdag 08-12",
    );
    await input.setValue("Pakket ophalen");
    await w.get("[data-testid=day-add] form").trigger("submit");
    expect(mocks.addTask).toHaveBeenCalledWith({
      todoListId: "L",
      name: "Pakket ophalen",
      plannedDate: "2026-12-08",
    });
  });

  it("een verleden dag heeft geen toevoegrij; Niet ingepland wel", async () => {
    const w = mountSection();
    await w
      .get("[data-testid=day-add] [data-testid=task-add-open]")
      .trigger("click");
    await w.get('button[aria-label="Vorige dag"]').trigger("click");
    expect(w.find("[data-testid=day-add]").exists()).toBe(false);
    expect(w.find("[data-testid=unassigned-add]").exists()).toBe(true);
    expect(w.vm.$.exposed?.handleBack()).toBe(true); // terug naar vandaag
    await nextTick();
    expect(w.find("[data-testid=day-add] input").exists()).toBe(false);
  });

  it("de rij van Niet ingepland voegt toe zonder datum; één rij tegelijk open", async () => {
    const w = mountSection();
    await w
      .get("[data-testid=day-add] [data-testid=task-add-open]")
      .trigger("click");
    await w
      .get("[data-testid=unassigned-add] [data-testid=task-add-open]")
      .trigger("click");
    expect(w.find("[data-testid=day-add] input").exists()).toBe(false);
    const input = w.get("[data-testid=unassigned-add] input");
    expect(input.attributes("aria-label")).toBe("Nieuwe taak, niet ingepland");
    await input.setValue("Cadeau Sanne");
    await w.get("[data-testid=unassigned-add] form").trigger("submit");
    expect(mocks.addTask).toHaveBeenCalledWith({
      todoListId: "L",
      name: "Cadeau Sanne",
      plannedDate: null,
    });
  });
});

describe("TasksSection — per takenlijst (LST-0050)", () => {
  it("toont alleen de taken van de meegegeven lijst", () => {
    mocks.tasks.value = [
      task({ id: "mine", plannedDate: TODAY }),
      task({ id: "other", todoListId: "B", plannedDate: TODAY }),
      task({ id: "otherU", todoListId: "B" }),
    ];
    const w = mountSection();
    expect(dayIds(w)).toEqual(["mine"]);
    expect(unassignedIds(w)).toEqual([]);
  });
});

describe("TasksSection — verwijderen in twee stappen (§8.6)", () => {
  it("eerste klik wapent, tweede verwijdert; één knop tegelijk", async () => {
    mocks.tasks.value = [
      task({ id: "a", plannedDate: TODAY }),
      task({ id: "b" }),
    ];
    const w = mountSection();
    const del = (id: string) =>
      w.get(`[data-task-id=${id}] [data-testid=task-delete]`);

    await del("a").trigger("click");
    expect(del("a").attributes("aria-pressed")).toBe("true");
    expect(mocks.deleteTask).not.toHaveBeenCalled();

    await del("b").trigger("click");
    expect(del("a").attributes("aria-pressed")).toBe("false");
    expect(del("b").attributes("aria-pressed")).toBe("true");

    await del("b").trigger("click");
    expect(mocks.deleteTask).toHaveBeenCalledWith("b");
  });

  it("wisselen van dag heft de bevestiging op", async () => {
    mocks.tasks.value = [task({ id: "b" })];
    const w = mountSection();
    await w.get("[data-task-id=b] [data-testid=task-delete]").trigger("click");
    await w.get('button[aria-label="Volgende dag"]').trigger("click");
    expect(
      w
        .get("[data-task-id=b] [data-testid=task-delete]")
        .attributes("aria-pressed"),
    ).toBe("false");
  });
});

describe("TasksSection — oudere dagen", () => {
  it("offline: de NL-melding in plaats van de lege staat", async () => {
    mocks.loadTasksForDay.mockResolvedValue({
      ok: false,
      error: NETWORK_ERROR,
    });
    const w = mountSection();
    for (let i = 0; i < 91; i += 1) {
      await w.get('button[aria-label="Vorige dag"]').trigger("click");
    }
    await vi.waitFor(() =>
      expect(w.find("[data-testid=day-message]").exists()).toBe(true),
    );
    expect(w.get("[data-testid=day-message]").text()).toBe(
      "Oudere dagen zijn alleen online te bekijken.",
    );
    expect(w.find("[data-testid=day-empty]").exists()).toBe(false);
  });

  it("tijdens het laden: aria-busy op de daglijst", async () => {
    mocks.loadTasksForDay.mockReturnValue(new Promise(() => {}));
    const w = mountSection();
    for (let i = 0; i < 91; i += 1) {
      await w.get('button[aria-label="Vorige dag"]').trigger("click");
    }
    expect(w.get("[data-testid=day-list]").attributes("aria-busy")).toBe(
      "true",
    );
  });
});

describe("TasksSection — terugknop (§8.13)", () => {
  it("volgorde: veld sluiten → bevestiging opheffen → naar vandaag → niets", async () => {
    mocks.tasks.value = [task({ id: "b" })];
    const w = mountSection();
    const vm = w.vm as unknown as { handleBack: () => boolean };

    await w.get('button[aria-label="Volgende dag"]').trigger("click");
    await w.get("[data-task-id=b] [data-testid=task-delete]").trigger("click");
    await w
      .get("[data-testid=unassigned-add] [data-testid=task-add-open]")
      .trigger("click");

    expect(vm.handleBack()).toBe(true);
    await nextTick();
    expect(w.find("[data-testid=unassigned-add] input").exists()).toBe(false);

    expect(vm.handleBack()).toBe(true);
    await nextTick();
    expect(
      w
        .get("[data-task-id=b] [data-testid=task-delete]")
        .attributes("aria-pressed"),
    ).toBe("false");

    expect(vm.handleBack()).toBe(true);
    await nextTick();
    expect(day(w)).toEqual(["Maandag", "07-12"]);

    expect(vm.handleBack()).toBe(false);
  });

  it("niet meer zichtbaar (active false): open veld en bevestiging vervallen", async () => {
    mocks.tasks.value = [task({ id: "b" })];
    const w = mountSection();
    await w.get("[data-task-id=b] [data-testid=task-delete]").trigger("click");
    await w
      .get("[data-testid=day-add] [data-testid=task-add-open]")
      .trigger("click");
    await w.setProps({ active: false });
    expect(w.find("[data-testid=day-add] input").exists()).toBe(false);
    expect(
      w
        .get("[data-task-id=b] [data-testid=task-delete]")
        .attributes("aria-pressed"),
    ).toBe("false");
  });
});
