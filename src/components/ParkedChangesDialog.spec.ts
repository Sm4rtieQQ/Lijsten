import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

import type { List, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry, discardEntry } from "../lib/outbox";
import { stubDialog } from "../lib/testing/dialogStub";

/** Het venster met niet verstuurde wijzigingen (LST-0070). */

const mocks = vi.hoisted(() => ({
  syncNow: vi.fn(),
  discardParked: vi.fn(),
  refs: null as null | {
    parked: { value: OutboxEntry[] };
    parkedWithLater: { value: Set<string> };
    lists: { value: List[] };
    todoLists: { value: TodoList[] };
  },
}));

vi.mock("../composables/useSync", async () => {
  const { ref } = await import("vue");
  const parked = ref<OutboxEntry[]>([]);
  const parkedWithLater = ref(new Set<string>());
  const lists = ref<List[]>([]);
  const todoLists = ref<TodoList[]>([]);
  mocks.refs = { parked, parkedWithLater, lists, todoLists };
  return {
    useSync: () => ({
      parked,
      parkedWithLater,
      syncNow: mocks.syncNow,
      discardParked: mocks.discardParked,
    }),
  };
});
vi.mock("../composables/useLists", () => ({
  useLists: () => ({ lists: mocks.refs!.lists }),
}));
vi.mock("../composables/useTodoLists", () => ({
  useTodoLists: () => ({ todoLists: mocks.refs!.todoLists }),
}));

import ParkedChangesDialog from "./ParkedChangesDialog.vue";

const AT = "2026-12-07T09:00:00.000Z";
const parkedOp = (op: OutboxOpPayload): OutboxEntry => ({
  ...createOutboxEntry(op),
  attempts: 3,
  lastError: "Geen toegang tot deze gegevens.",
  lastCode: "42501",
  parkedAt: AT,
});
const newItem = (id: string, text: string): OutboxEntry =>
  parkedOp({
    type: "item.create",
    item: { id, listId: "L1", text, done: false, position: 0, createdAt: AT },
  });

let restore: () => void;
let wrapper: VueWrapper;

async function open(...entries: OutboxEntry[]): Promise<void> {
  mocks.refs!.parked.value = entries;
  wrapper = mount(ParkedChangesDialog, { attachTo: document.body });
  await nextTick();
}

const rows = () => wrapper.findAll('[data-testid="parked-change"]');
const discardButton = (row: number) => rows()[row]!.get("button");
const retryButton = () =>
  wrapper.findAll("button").find((b) => b.text() === "Probeer opnieuw")!;

beforeEach(() => {
  vi.useFakeTimers();
  restore = stubDialog();
  mocks.syncNow.mockReset();
  mocks.discardParked.mockReset();
  mocks.discardParked.mockImplementation((opId: string) => {
    mocks.refs!.parked.value = discardEntry(mocks.refs!.parked.value, opId);
    return Promise.resolve();
  });
  mocks.refs!.lists.value = [
    { id: "L1", title: "Boodschappen", createdAt: AT, items: [] },
  ];
  mocks.refs!.todoLists.value = [];
});

afterEach(() => {
  wrapper.unmount();
  restore();
  vi.useRealTimers();
});

describe("ParkedChangesDialog (LST-0070)", () => {
  it("toont per wijziging de naam en wat er gebeurde, zonder code of fout", async () => {
    await open(
      newItem("I1", "Havermelk"),
      parkedOp({ type: "item.delete", itemId: "I2", listId: "weg" }),
    );
    expect(wrapper.get("dialog").attributes("open")).toBeDefined();
    expect(wrapper.get("h2").text()).toBe("Niet verstuurd");
    expect(
      rows().map((r) => r.get('[data-testid="parked-name"]').text()),
    ).toEqual(["Havermelk", "Een item"]);
    expect(
      rows().map((r) => r.get('[data-testid="parked-detail"]').text()),
    ).toEqual(["Item toegevoegd aan Boodschappen", "Item verwijderd"]);
    expect(wrapper.html()).not.toContain("42501");
    expect(wrapper.html()).not.toContain("Geen toegang");
  });

  it("weggooien vraagt twee tikken; de eerste zegt het in de knop", async () => {
    await open(newItem("I1", "Havermelk"), newItem("I2", "Kaas"));
    expect(discardButton(0).attributes("aria-pressed")).toBe("false");
    expect(discardButton(0).attributes("aria-label")).toBe(
      "Havermelk weggooien (Item toegevoegd aan Boodschappen)",
    );

    await discardButton(0).trigger("click");
    expect(mocks.discardParked).not.toHaveBeenCalled();
    expect(discardButton(0).attributes("aria-pressed")).toBe("true");
    expect(discardButton(0).attributes("aria-label")).toBe(
      "Bevestigen: Havermelk weggooien (Item toegevoegd aan Boodschappen)",
    );
    expect(wrapper.find('[data-testid="parked-warning"]').exists()).toBe(false);

    const { opId } = mocks.refs!.parked.value[0]!;
    await discardButton(0).trigger("click");
    expect(mocks.discardParked).toHaveBeenCalledExactlyOnceWith(opId);
    expect(rows()).toHaveLength(1);
    expect(wrapper.emitted("close")).toBeUndefined();
  });

  it("neemt weggooien latere wijzigingen mee, dan staat dat er na de eerste tik, ook in de naam van de knop", async () => {
    const entry = newItem("I1", "Melk");
    mocks.refs!.parkedWithLater.value = new Set([entry.opId]);
    await open(entry, newItem("I2", "Brood"));
    const text = "Gooit ook latere wijzigingen hiervan weg.";
    expect(wrapper.text()).not.toContain(text);

    await discardButton(0).trigger("click");
    expect(wrapper.findAll('[data-testid="parked-warning"]')).toHaveLength(1);
    expect(rows()[0]!.text()).toContain(text);
    expect(discardButton(0).attributes("aria-label")).toContain(text);

    await discardButton(1).trigger("click");
    expect(wrapper.text()).not.toContain(text);
    mocks.refs!.parkedWithLater.value = new Set();
  });

  it("een nieuw lijstje: na de eerste tik staat er wat er nog meer weggaat, 5 s lang", async () => {
    await open(
      parkedOp({ type: "list.create", listId: "L2", title: "Vakantie" }),
    );
    const warning = () => wrapper.find('[data-testid="parked-warning"]');
    expect(warning().exists()).toBe(false);

    await discardButton(0).trigger("click");
    expect(warning().text()).toBe("Gooit ook alles in dit lijstje weg.");
    expect(discardButton(0).attributes("aria-label")).toContain(
      "Gooit ook alles in dit lijstje weg.",
    );

    await vi.advanceTimersByTimeAsync(5000);
    expect(warning().exists()).toBe(false);
    expect(discardButton(0).attributes("aria-pressed")).toBe("false");
  });

  it("na het weggooien gaat de focus naar de volgende knop", async () => {
    await open(
      newItem("I1", "Havermelk"),
      newItem("I2", "Kaas"),
      newItem("I3", "Brood"),
    );
    const discard = async (row: number): Promise<void> => {
      await discardButton(row).trigger("click");
      await discardButton(row).trigger("click");
      await nextTick();
    };
    await discard(0);
    expect(document.activeElement).toBe(discardButton(0).element);
    await discard(1);
    expect(document.activeElement).toBe(retryButton().element);
  });

  it("na de laatste regel sluit het venster", async () => {
    await open(newItem("I1", "Havermelk"));
    await discardButton(0).trigger("click");
    await discardButton(0).trigger("click");
    await nextTick();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("Probeer opnieuw doet een volledige sync; lukt alles, dan sluit het venster", async () => {
    await open(newItem("I1", "Havermelk"));
    await retryButton().trigger("click");
    expect(mocks.syncNow).toHaveBeenCalledTimes(1);
    expect(wrapper.emitted("close")).toBeUndefined();

    mocks.refs!.parked.value = [];
    await nextTick();
    expect(wrapper.emitted("close")).toHaveLength(1);
  });

  it("verdwijnt de gewapende regel vanzelf, dan is niets meer gewapend", async () => {
    const first = newItem("I1", "Havermelk");
    const second = newItem("I2", "Kaas");
    await open(first, second);
    await discardButton(0).trigger("click");
    mocks.refs!.parked.value = [second];
    await nextTick();
    mocks.refs!.parked.value = [first, second];
    await nextTick();
    expect(discardButton(0).attributes("aria-pressed")).toBe("false");
  });

  it("een nieuwe stand met dezelfde regels laat de knop gewapend", async () => {
    const first = newItem("I1", "Havermelk");
    await open(first);
    await discardButton(0).trigger("click");
    mocks.refs!.parked.value = [{ ...first, attempts: 4 }];
    await nextTick();
    expect(discardButton(0).attributes("aria-pressed")).toBe("true");
  });

  it("de sluitknop en ESC sluiten zonder iets weg te gooien", async () => {
    await open(newItem("I1", "Havermelk"));
    await wrapper.get('button[aria-label="Sluiten"]').trigger("click");
    expect(wrapper.emitted("close")).toHaveLength(1);
    wrapper.unmount();

    await open(newItem("I1", "Havermelk"));
    await wrapper.get("dialog").trigger("cancel");
    expect(wrapper.emitted("close")).toHaveLength(1);
    expect(mocks.discardParked).not.toHaveBeenCalled();
  });
});
