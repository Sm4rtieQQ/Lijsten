import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref, type Ref } from "vue";

import type { Task, TodoList } from "../types/app";

const mocks = vi.hoisted(() => ({
  todoLists: null as unknown as Ref<TodoList[]>,
  updateTask: vi.fn(),
}));

vi.mock("../composables/useTasks", () => ({
  useTasks: () => ({ updateTask: mocks.updateTask }),
}));
vi.mock("../composables/useTodoLists", () => ({
  useTodoLists: () => ({ todoLists: mocks.todoLists }),
}));

import { handleBack } from "../composables/useBackNavigation";
import { formatDateTime } from "../lib/taskFormat";
import TaskDetailDialog from "./TaskDetailDialog.vue";
import { stubDialog } from "../lib/testing/dialogStub";
import UiButton from "./ui/UiButton.vue";

const CREATED = new Date(2026, 11, 1, 8, 0).toISOString();
const UPDATED = new Date(2026, 11, 5, 17, 30).toISOString();
const DONE = new Date(2026, 11, 7, 14, 5).toISOString();

function list(id: string, title: string): TodoList {
  return { id, title, createdAt: CREATED, updatedAt: CREATED };
}
function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "t1",
    todoListId: "A",
    name: "Tandarts bellen",
    description: "Voor de controle",
    plannedDate: "2026-12-09",
    position: 0,
    completedAt: null,
    completedOn: null,
    createdAt: CREATED,
    updatedAt: UPDATED,
    ...overrides,
  };
}

let wrapper: VueWrapper | undefined;
let restore: () => void;

function mountDialog(t: Task = task()) {
  wrapper = mount(TaskDetailDialog, {
    props: { task: t },
    attachTo: document.body,
  });
  return wrapper;
}
const name = () =>
  wrapper!.get<HTMLInputElement>('[data-testid="detail-name"]');
const description = () =>
  wrapper!.get<HTMLTextAreaElement>('[data-testid="detail-description"]');
/** De (onzichtbare) native datuminput van het datumveld: de ISO-waarde. */
const date = () =>
  wrapper!.get<HTMLInputElement>(
    '[data-testid="detail-date"] input[type="date"]',
  );
/** De knop van het datumveld: de datum als NL-tekst (LST-0051). */
const dateButton = () =>
  wrapper!.get<HTMLButtonElement>(
    '[data-testid="detail-date"] [data-testid="date-field-open"]',
  );
const listSelect = () =>
  wrapper!.get<HTMLSelectElement>('[data-testid="detail-list"]');
const submit = () => wrapper!.get("form").trigger("submit");

beforeEach(async () => {
  restore = stubDialog();
  mocks.todoLists = ref([list("A", "Taken"), list("B", "Werk")]);
  mocks.updateTask.mockReset();
  mocks.updateTask.mockReturnValue({ ok: true, id: "t1" });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  restore();
});

describe("TaskDetailDialog — velden (LST-0042)", () => {
  it("`Annuleren` en `Opslaan` zijn een gelijk paar (LST-0113)", () => {
    const pair = mountDialog()
      .findAllComponents(UiButton)
      .map((button) => [button.text(), button.props("variant")]);
    expect(pair).toEqual([
      ["Annuleren", "outline"],
      ["Opslaan", "solid"],
    ]);
  });

  it("opent als modale dialoog met de taak ingevuld", async () => {
    mountDialog();
    await nextTick();
    await nextTick();
    const dialog = wrapper!.get("dialog");
    expect(dialog.attributes("open")).toBeDefined();
    expect(dialog.attributes("aria-modal")).toBe("true");
    expect(name().element.value).toBe("Tandarts bellen");
    expect(description().element.value).toBe("Voor de controle");
    expect(date().element.value).toBe("2026-12-09");
    // Dag-maand-jaar in het Nederlands, welke taal het apparaat ook heeft.
    expect(dateButton().text()).toBe("09/12/2026");
    expect(listSelect().element.value).toBe("A");
  });

  it("zet de focus op de naam", async () => {
    mountDialog();
    await nextTick();
    await nextTick();
    expect(document.activeElement).toBe(name().element);
  });

  it("begrenst naam (160) en beschrijving (2000)", () => {
    mountDialog();
    expect(name().attributes("maxlength")).toBe("160");
    expect(description().attributes("maxlength")).toBe("2000");
  });

  it("geeft elk veld een label", () => {
    mountDialog();
    const fields: Array<
      [HTMLElement & { labels: NodeListOf<HTMLLabelElement> | null }, string]
    > = [
      [name().element, "Naam"],
      [description().element, "Beschrijving"],
      [dateButton().element, "Datum"],
      [listSelect().element, "Takenlijst"],
    ];
    for (const [field, label] of fields) {
      expect(field.labels).toHaveLength(1);
      expect(field.labels?.[0]?.textContent?.trim().startsWith(label)).toBe(
        true,
      );
    }
  });

  it("toont een taak zonder beschrijving en datum met lege velden", () => {
    mountDialog(task({ description: null, plannedDate: null }));
    expect(description().element.value).toBe("");
    expect(date().element.value).toBe("");
    expect(dateButton().text()).toBe("Geen datum");
  });

  it("biedt alle takenlijsten van de gebruiker aan", () => {
    mountDialog();
    expect(
      listSelect()
        .findAll("option")
        .map((o) => o.text()),
    ).toEqual(["Taken", "Werk"]);
  });
});

describe("TaskDetailDialog — tijden (alleen lezen)", () => {
  it("toont Aangemaakt en Laatst gewijzigd in het Nederlands", () => {
    mountDialog();
    expect(wrapper!.get('[data-testid="time-created"]').text()).toBe(
      formatDateTime(CREATED),
    );
    expect(wrapper!.get('[data-testid="time-created"]').text()).toBe(
      "01/12/2026, 08:00",
    );
    expect(wrapper!.get('[data-testid="time-updated"]').text()).toBe(
      "05/12/2026, 17:30",
    );
    expect(wrapper!.text()).toContain("Aangemaakt");
    expect(wrapper!.text()).toContain("Laatst gewijzigd");
  });

  it("toont Afgerond alleen bij een afgeronde taak", () => {
    mountDialog();
    expect(wrapper!.find('[data-testid="time-completed"]').exists()).toBe(
      false,
    );
    expect(wrapper!.text()).not.toContain("Afgerond");

    wrapper!.unmount();
    mountDialog(task({ completedAt: DONE, completedOn: "2026-12-07" }));
    expect(wrapper!.get('[data-testid="time-completed"]').text()).toBe(
      "07/12/2026, 14:05",
    );
    expect(wrapper!.text()).toContain("Afgerond");
  });

  it("de tijden zijn tekst, geen velden", () => {
    mountDialog();
    const times = wrapper!.get('[data-testid="detail-times"]');
    expect(times.find("input, textarea, select").exists()).toBe(false);
  });
});

describe("TaskDetailDialog — opslaan", () => {
  it("bewaart alleen wat veranderd is, in één updateTask", async () => {
    mountDialog();
    await name().setValue("Tandarts afspraak maken");
    await submit();
    expect(mocks.updateTask).toHaveBeenCalledTimes(1);
    expect(mocks.updateTask).toHaveBeenCalledWith("t1", {
      name: "Tandarts afspraak maken",
    });
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("een naam die alleen in spaties verschilt is geen wijziging", async () => {
    mountDialog();
    await name().setValue("  Tandarts bellen ");
    await submit();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("zonder wijziging sluit hij zonder updateTask", async () => {
    mountDialog();
    await submit();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("een leeg gemaakte beschrijving wordt null", async () => {
    mountDialog();
    await description().setValue("  \n ");
    await submit();
    expect(mocks.updateTask).toHaveBeenCalledWith("t1", {
      description: null,
    });
  });

  it("een nieuwe beschrijving gaat mee", async () => {
    mountDialog(task({ description: null }));
    await description().setValue("Eerst de verzekering");
    await submit();
    expect(mocks.updateTask).toHaveBeenCalledWith("t1", {
      description: "Eerst de verzekering",
    });
  });

  it("de datum is te zetten, te wijzigen en te wissen (wissen → null)", async () => {
    mountDialog(task({ plannedDate: null }));
    await date().setValue("2026-12-12");
    await submit();
    expect(mocks.updateTask).toHaveBeenLastCalledWith("t1", {
      plannedDate: "2026-12-12",
    });

    wrapper!.unmount();
    mountDialog();
    await date().setValue("2026-12-20");
    await submit();
    expect(mocks.updateTask).toHaveBeenLastCalledWith("t1", {
      plannedDate: "2026-12-20",
    });

    wrapper!.unmount();
    mountDialog();
    await wrapper!.get('button[aria-label="Datum wissen"]').trigger("click");
    expect(dateButton().text()).toBe("Geen datum");
    await submit();
    expect(mocks.updateTask).toHaveBeenLastCalledWith("t1", {
      plannedDate: null,
    });
  });

  it("een andere lijst kiezen is één updateTask met todoListId", async () => {
    mountDialog();
    await listSelect().setValue("B");
    await submit();
    expect(mocks.updateTask).toHaveBeenCalledTimes(1);
    expect(mocks.updateTask).toHaveBeenCalledWith("t1", { todoListId: "B" });
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("meerdere wijzigingen gaan in één updateTask mee", async () => {
    mountDialog();
    await name().setValue("Nieuw");
    await date().setValue("");
    await listSelect().setValue("B");
    await submit();
    expect(mocks.updateTask).toHaveBeenCalledTimes(1);
    expect(mocks.updateTask).toHaveBeenCalledWith("t1", {
      name: "Nieuw",
      plannedDate: null,
      todoListId: "B",
    });
  });

  it("toont een geweigerde naam als melding, blijft open en wijst de naam aan (LST-0057)", async () => {
    mocks.updateTask.mockReturnValue({
      ok: false,
      error: "Geef de taak een naam.",
    });
    mountDialog();
    await name().setValue("");
    await submit();
    const alert = wrapper!.get('[role="alert"]');
    expect(alert.text()).toBe("Geef de taak een naam.");
    expect(wrapper!.emitted("close")).toBeUndefined();
    expect(wrapper!.get("dialog").attributes("open")).toBeDefined();
    expect(name().attributes("aria-invalid")).toBe("true");
    expect(name().attributes("aria-describedby")).toBe(alert.attributes("id"));
    expect(alert.attributes("id")).toBeTruthy();
    // Typen wist de melding en daarmee ook de verwijzing.
    await name().setValue("a");
    expect(name().attributes("aria-invalid")).toBeUndefined();
    expect(name().attributes("aria-describedby")).toBeUndefined();
  });

  it("een te lange naam wijst ook de naam aan; een melding over iets anders niet", async () => {
    mocks.updateTask.mockReturnValue({
      ok: false,
      error: "De naam mag hooguit 160 tekens hebben.",
    });
    mountDialog();
    await name().setValue("x");
    await submit();
    expect(name().attributes("aria-invalid")).toBe("true");

    mocks.updateTask.mockReturnValue({
      ok: false,
      error: "Kies een geldige datum.",
    });
    await name().setValue("y");
    await submit();
    expect(wrapper!.get('[role="alert"]').text()).toBe(
      "Kies een geldige datum.",
    );
    // De melding gaat over de datum: de naam is niet ongeldig.
    expect(name().attributes("aria-invalid")).toBeUndefined();
    expect(name().attributes("aria-describedby")).toBeUndefined();
  });

  it("de melding verdwijnt zodra de gebruiker verder typt", async () => {
    mocks.updateTask.mockReturnValue({ ok: false, error: "Fout." });
    mountDialog();
    await name().setValue("");
    await submit();
    expect(wrapper!.find('[role="alert"]').exists()).toBe(true);
    await name().setValue("a");
    expect(wrapper!.find('[role="alert"]').exists()).toBe(false);
  });

  it("een niet-bestaande taak (error null) sluit zonder melding", async () => {
    mocks.updateTask.mockReturnValue({ ok: false, error: null });
    mountDialog();
    await name().setValue("Anders");
    await submit();
    expect(wrapper!.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("een wijziging van buiten (sync) overschrijft de invoer niet", async () => {
    mountDialog();
    await name().setValue("Mijn tekst");
    await wrapper!.setProps({
      task: task({ name: "Van de server", updatedAt: DONE }),
    });
    expect(name().element.value).toBe("Mijn tekst");
    expect(wrapper!.get('[data-testid="time-updated"]').text()).toBe(
      "07/12/2026, 14:05",
    );
  });
});

describe("TaskDetailDialog — sluiten zonder opslaan (§8.13)", () => {
  it("Annuleren sluit zonder updateTask", async () => {
    mountDialog();
    await name().setValue("Niet bewaren");
    await wrapper!.get('[data-testid="detail-cancel"]').trigger("click");
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("ESC sluit zonder updateTask", async () => {
    mountDialog();
    await nextTick();
    await nextTick();
    await wrapper!.get("dialog").trigger("cancel");
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("de terugknop sluit de dialoog eerst", async () => {
    mountDialog();
    await nextTick();
    await nextTick();
    expect(handleBack()).toBe(true);
    await nextTick();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    expect(wrapper!.emitted("close")).toHaveLength(1);
    expect(handleBack()).toBe(false);
  });
});
