import { ref, watch, type Ref } from "vue";

import {
  createOutboxEntry,
  pinnedKeys,
  pruneQueueForList,
  reviveLists,
} from "../lib/outbox";
import { mergeLists } from "../lib/pullMerge";
import { replayLists } from "../lib/replayQueue";
import {
  loadLists,
  saveLists,
  loadQueue,
  loadTodoTab,
  loadView,
  saveQueue,
  saveTodoTab,
  saveView,
  storageWasFull,
  clearUserData,
  browserStorage,
  type Section,
} from "../lib/storage";
import { pullListsFromServer } from "../lib/sync";
import { supabase } from "../lib/supabase";
import {
  PULL_DROPPED,
  type OutboxEntry,
  type OutboxOpPayload,
  type PullResult,
} from "../types/sync";
import {
  createList,
  createListItem,
  type List,
  type ListItem,
  type TodoTab,
} from "../types/app";
import { normalizeListTitle } from "../lib/taskValidation";
import { reorderedBy } from "../lib/utils";
import { todoLists, todoListsKnown } from "./todoListState";
import type { TaskResult } from "./useTasks";
import { markDirty, registerPuller, syncWithServer } from "./useSync";

/**
 * Lijst-data + alle mutaties via de outbox (singleton-state).
 *
 * Regels (AGENTS.md §7 en §11):
 * - Server wordt alleen geschreven via per-entiteit outbox-operaties.
 * - Cache en outbox zijn per `userId` gescopeed (`lib/storage.ts`).
 * - Bij wisselen van gebruiker wordt state volledig gereset; er wordt nooit
 *   data van de vorige gebruiker gelezen of getoond.
 * - De array-volgorde van items/lijsten is de weergave-volgorde; na een
 *   volgorde-wijziging wordt een `item.reorder`/`list.reorder`-operatie
 *   geënqueued zodat de `position` op de server blijft kloppen.
 */
const lists: Ref<List[]> = ref([]);
const activeListId: Ref<string | null> = ref(null);
/** Sectie van het beginscherm: Lijstjes of Taken (LST-0041). */
const activeSection: Ref<Section> = ref("lists");
/** De open takenlijst (LST-0051); alleen bij de sectie Taken. */
const activeTodoListId: Ref<string | null> = ref(null);
/** De weergave van een open takenlijst (LST-0088); één keuze voor alle. */
const activeTodoTab: Ref<TodoTab> = ref("day");
/**
 * Zijn de lijstjes van deze gebruiker op dit apparaat bekend: er is een
 * cache, een pull is gelukt of er is lokaal een lijstje gemaakt? Een leeg
 * apparaat vóór de eerste sync weet nog niet of er lijstjes zijn (LST-0060).
 */
const listsKnown: Ref<boolean> = ref(false);
const hydrateToken: Ref<number> = ref(0);
/** De gebruiker van wie de state nu geladen is; `null` = niemand (geen mutaties). */
let boundUser: string | null = null;
/**
 * Telt elke lokale mutatie. Een pull vergelijkt de stand van vóór en na het
 * request: is er intussen iets gewijzigd, dan gaat de pull niet over de
 * lokale state heen (ook niet als die wijziging al verstuurd is).
 */
let mutationCount = 0;

/**
 * Zet operaties in de wachtrij, in één schrijfactie. Roep dit aan vóór elke
 * lokale wijziging (state en cache): lukt de wachtrij niet (volle opslag),
 * dan gooit dit en verandert er niets, in plaats van een wijziging te tonen
 * die nooit verstuurd wordt (LST-0058). `base`: de wachtrij waaraan de
 * operaties worden toegevoegd (bv. eerst geschoond), anders de opgeslagen.
 */
function enqueue(
  ops: OutboxOpPayload | OutboxOpPayload[],
  base?: OutboxEntry[],
): void {
  const user = boundUser;
  if (!user) return;
  const queue = base ?? loadQueue(user, browserStorage);
  for (const op of Array.isArray(ops) ? ops : [ops]) {
    queue.push(createOutboxEntry(op));
  }
  saveQueue(user, queue, browserStorage);
  mutationCount += 1;
  markDirty();
}

function persistLists(): void {
  const user = boundUser;
  if (!user) return;
  // Volle opslag: de wijziging staat al in de wachtrij en gaat dus mee; alleen
  // de lokale kopie loopt achter tot de volgende keer (LST-0071).
  storageWasFull(() => saveLists(user, lists.value, browserStorage));
  listsKnown.value = true;
}

/** Vervangt de items van één lijst (immutable, voor reactiviteit). */
function setItems(listId: string, items: ListItem[]): void {
  lists.value = lists.value.map((l) => (l.id === listId ? { ...l, items } : l));
}

function findList(listId: string): List | undefined {
  return lists.value.find((l) => l.id === listId);
}

/** Valt terug op het overzicht als de open lijst niet (meer) bestaat. */
function ensureActiveListExists(): void {
  const id = activeListId.value;
  if (id && !findList(id)) setActiveList(null);
}

/**
 * Valt terug op het takenoverzicht als de open takenlijst niet (meer) bestaat.
 * Alleen als de takenlijsten bekend zijn: op een leeg apparaat vóór de eerste
 * pull blijft het id staan (de lijst kan nog binnenkomen).
 */
function ensureActiveTodoListExists(): void {
  const id = activeTodoListId.value;
  if (!id || !todoListsKnown.value) return;
  if (!todoLists.value.some((l) => l.id === id)) setActiveTodoList(null);
}
// Lokaal verwijderd, of een pull na een verwijdering elders (§8.13).
watch([todoLists, todoListsKnown], ensureActiveTodoListExists, {
  flush: "sync",
});

/**
 * Offline-first hydrate: cache laden met de wachtende wijzigingen eroverheen →
 * laatst bezochte pagina herstellen → eigen outbox leegmaken → server pullen
 * (AGENTS.md §8.13).
 */
async function hydrate(userId: string): Promise<void> {
  boundUser = userId;
  hydrateToken.value += 1;

  const cached = loadLists(userId, browserStorage);
  // De kopie kan achterlopen op de wachtrij (volle opslag, LST-0089). Vóór
  // `ensureActiveListExists`: de open lijst kan alleen nog in de wachtrij staan.
  lists.value = replayLists(cached ?? [], loadQueue(userId, browserStorage));
  listsKnown.value = cached !== null;
  const view = loadView(userId, browserStorage);
  activeSection.value = view.section;
  activeListId.value = view.listId;
  activeTodoListId.value = view.todoListId;
  activeTodoTab.value = loadTodoTab(userId, browserStorage);
  ensureActiveListExists();
  ensureActiveTodoListExists();

  await refreshData();
}

/**
 * Verversen = volledige sync via `useSync` (outbox pushen, dan de server
 * binnenhalen), zodat de pill meeloopt (AGENTS.md §7.4).
 */
function refreshData(): Promise<void> {
  return syncWithServer();
}

/**
 * De pull-stap van een volledige sync (geregistreerd bij `useSync`).
 * Alleen als de outbox niets meer kan versturen: anders heeft de lokale cache
 * nog ongeverifieerde wijzigingen en blijft de lokale state leidend. Staan er
 * alleen geparkeerde operaties (en wat erachter wacht), dan komt de server
 * binnen behalve voor hun sleutels (`pinnedKeys`, LST-0059).
 *
 * Dat geldt ook ná het request (AGENTS.md §7.3): staat er dan iets nieuws in
 * de outbox (bv. uit een ander tabblad), of is er tijdens de pull lokaal iets
 * gewijzigd, dan wordt het antwoord weggegooid. Het antwoord kan van vóór die
 * wijziging zijn, dus het zou haar van het scherm halen tot de volgende sync.
 */
async function pullFromServer(): Promise<PullResult> {
  const user = boundUser;
  if (!user) return null;
  if (!supabase) {
    listsKnown.value = true; // zonder server komt er niets meer binnen
    return null;
  }
  const token = hydrateToken.value;
  const pinnedBefore = pinnedKeys(loadQueue(user, browserStorage));
  if (pinnedBefore === null) return PULL_DROPPED;
  const mutationsBefore = mutationCount;

  const { data, error } = await pullListsFromServer(user, supabase);
  if (token !== hydrateToken.value) return PULL_DROPPED; // gebruiker gewisseld
  if (error) return error;
  const pinnedAfter = pinnedKeys(loadQueue(user, browserStorage));
  if (mutationCount !== mutationsBefore || pinnedAfter === null) {
    return PULL_DROPPED; // lokale state blijft leidend; `useSync` haalt later in
  }
  // Vóór én na: een ander tabblad kan een geparkeerde operatie intussen
  // verstuurd hebben, terwijl het antwoord nog van daarvoor is.
  const pinned = new Set([...pinnedBefore, ...pinnedAfter]);
  const revived = reviveLists(
    loadQueue(user, browserStorage),
    data,
    lists.value,
    (list) => ({ type: "list.create", listId: list.id, title: list.title }),
  );
  for (const id of revived.ids) pinned.add(`list:${id}`);
  const merged = mergeLists(data, lists.value, pinned);
  lists.value = merged;
  listsKnown.value = true;
  saveLists(user, merged, browserStorage);
  // Op een ander apparaat verwijderd → terug naar het overzicht.
  ensureActiveListExists();
  if (revived.ids.size > 0) {
    // De volgorde zet hem terug op zijn plek. Als laatste: dit gooit bij een
    // volle opslag, en de lijsten zijn dan wel binnen (LST-0090).
    const listIds = merged.map((list) => list.id);
    enqueue({ type: "list.reorder", listIds }, revived.queue);
  }
  return null;
}

/** Weggegooide nieuwe lijstjes en items (`useSync`, LST-0070). */
function dropDiscarded(keys: ReadonlySet<string>): void {
  mutationCount += 1;
  lists.value = lists.value
    .filter((l) => !keys.has(`list:${l.id}`))
    .map((l) => ({
      ...l,
      items: l.items.filter((item) => !keys.has(`item:${item.id}`)),
    }));
  persistLists();
  ensureActiveListExists();
}
registerPuller(pullFromServer, "lists", dropDiscarded);

/**
 * Wist de in-memory state en, tenzij `keepStoredData`, ook alle per-user keys
 * (uitloggen of gebruiker wisselen). Met `keepStoredData` (onvrijwillig
 * uitloggen) blijven cache en outbox van die gebruiker in localStorage staan,
 * zodat dezelfde gebruiker ze bij de volgende login alsnog synchroniseert. Ze
 * blijven per `userId` gescheiden: een andere gebruiker leest ze nooit.
 */
function reset(options: { keepStoredData?: boolean } = {}): void {
  if (boundUser && !options.keepStoredData) {
    try {
      clearUserData(boundUser, browserStorage);
    } catch {
      // Geen werkende opslag: uitloggen gaat door (LST-0133).
    }
  }
  boundUser = null;
  hydrateToken.value += 1;
  lists.value = [];
  listsKnown.value = false;
  activeListId.value = null;
  activeTodoListId.value = null;
  activeTodoTab.value = "day";
  activeSection.value = "lists";
}

function currentList(): List | undefined {
  return activeListId.value ? findList(activeListId.value) : undefined;
}

/** De lijst waarin item `itemId` staat. */
function findOwner(itemId: string): List | undefined {
  return lists.value.find((l) => l.items.some((i) => i.id === itemId));
}

// --- Mutaties (enqueueen in de outbox + lokale cache bijwerken) ---

/** Nieuw lijstje bovenaan; de titel wordt gevalideerd (1–24 tekens, LST-0060). */
function createNewList(title: string): TaskResult {
  if (!boundUser) return { ok: false, error: null };
  const clean = normalizeListTitle(title, "list");
  if (!clean.ok) return clean;
  const list = createList(clean.value);
  enqueue({ type: "list.create", listId: list.id, title: list.title });
  lists.value = [list, ...lists.value];
  persistLists();
  return { ok: true, id: list.id };
}

/** Hernoemt een lijstje; dezelfde titel stuurt niets (zoals een takenlijst). */
function renameList(listId: string, title: string): TaskResult {
  const current = findList(listId);
  if (!boundUser || !current) return { ok: false, error: null };
  const clean = normalizeListTitle(title, "list", current.title);
  if (!clean.ok) return clean;
  if (clean.value === current.title) return { ok: true, id: listId };
  enqueue({ type: "list.update", listId, title: clean.value });
  lists.value = lists.value.map((list) =>
    list.id === listId ? { ...list, title: clean.value } : list,
  );
  persistLists();
  return { ok: true, id: listId };
}

function deleteList(listId: string): void {
  const user = boundUser;
  if (!user) return;
  enqueue(
    { type: "list.delete", listId },
    pruneQueueForList(loadQueue(user, browserStorage), listId),
  );

  lists.value = lists.value.filter((list) => list.id !== listId);
  persistLists();
  ensureActiveListExists();
}

function addItem(listId: string, text: string): void {
  const clean = text.trim();
  const list = findList(listId);
  if (!boundUser || !clean || !list) return;

  // Nieuwste bovenaan (zoals de oude app). De nieuwe positie is één lager dan
  // de bovenste, zodat de rest niet hoeft te verschuiven: geen herschikking
  // van de hele lijst bij elk nieuw item (§7.3). Negatief mag; de server en de
  // pull sorteren op `position`.
  const top = list.items[0]?.position;
  const position = top === undefined ? 0 : top - 1;
  const item: ListItem = createListItem({ listId, text: clean, position });

  enqueue({ type: "item.create", item });
  setItems(listId, [item, ...list.items]);
  persistLists();
}

function updateItem(
  itemId: string,
  updater: (item: ListItem) => ListItem,
): void {
  const owner = findOwner(itemId);
  const found = owner?.items.find((i) => i.id === itemId);
  if (!boundUser || !owner || !found) return;
  const updated = updater(found);
  enqueue({ type: "item.update", item: updated });
  setItems(
    owner.id,
    owner.items.map((i) => (i.id === itemId ? updated : i)),
  );
  persistLists();
}

function toggleItem(itemId: string): void {
  updateItem(itemId, (item) => ({ ...item, done: !item.done }));
}

function renameItem(itemId: string, text: string): void {
  const clean = text.trim();
  // Ongewijzigd: niets te bewaren en dus ook niets te melden (zoals `renameList`).
  if (
    !clean ||
    clean === findOwner(itemId)?.items.find((i) => i.id === itemId)?.text
  )
    return;
  updateItem(itemId, (item) => ({ ...item, text: clean }));
}

function deleteItem(itemId: string): void {
  const owner = findOwner(itemId);
  if (!boundUser || !owner) return;
  enqueue({ type: "item.delete", itemId, listId: owner.id });
  setItems(
    owner.id,
    owner.items.filter((i) => i.id !== itemId),
  );
  persistLists();
}

function clearCompleted(listId: string): void {
  const list = findList(listId);
  if (!boundUser || !list) return;
  const done = list.items.filter((i) => i.done);
  if (done.length > 0) {
    enqueue(
      done.map((item) => ({ type: "item.delete", itemId: item.id, listId })),
    );
  }
  setItems(
    listId,
    list.items.filter((i) => !i.done),
  );
  persistLists();
}

/** Past de item-volgorde aan (drag & drop) en enqueued een reorder-operatie. */
function reorderItems(listId: string, itemIds: string[]): void {
  const list = findList(listId);
  if (!boundUser || !list) return;
  const reordered = reorderedBy(list.items, itemIds);
  if (!reordered) return;

  enqueue({ type: "item.reorder", listId, itemIds });
  setItems(
    listId,
    reordered.map((it, index) => ({ ...it, position: index })),
  );
  persistLists();
}

/** Past de lijst-volgorde aan (drag & drop) en enqueued een reorder-operatie. */
function reorderLists(listIds: string[]): void {
  if (!boundUser) return;
  const reordered = reorderedBy(lists.value, listIds);
  if (!reordered) return;

  enqueue({ type: "list.reorder", listIds });
  lists.value = reordered;
  persistLists();
}

/**
 * Opent een lijst (of `null` = overzicht) en onthoudt dat als laatste pagina.
 * Een lijst hoort bij de sectie Lijstjes: terug komt op dat overzicht uit.
 */
function setActiveList(listId: string | null): void {
  activeListId.value = listId;
  activeTodoListId.value = null;
  if (listId !== null) activeSection.value = "lists";
  saveCurrentView();
}

/**
 * Opent een takenlijst (of `null` = het takenoverzicht) en onthoudt dat
 * (LST-0051). Een takenlijst hoort bij Taken: terug komt op dat overzicht uit.
 */
function setActiveTodoList(todoListId: string | null): void {
  activeSection.value = "tasks";
  activeListId.value = null;
  activeTodoListId.value = todoListId;
  saveCurrentView();
}

/** Wisselt de sectie van het beginscherm en onthoudt die (LST-0041). */
function setActiveSection(section: Section): void {
  activeSection.value = section;
  activeListId.value = null;
  activeTodoListId.value = null;
  saveCurrentView();
}

/** Kiest de weergave van een takenlijst en onthoudt die (LST-0088). */
function setActiveTodoTab(tab: TodoTab): void {
  activeTodoTab.value = tab;
  const user = boundUser;
  if (!user) return;
  // Volle opslag: alleen de weergave wordt niet onthouden (LST-0071).
  storageWasFull(() => saveTodoTab(user, tab, browserStorage));
}

function saveCurrentView(): void {
  const user = boundUser;
  if (!user) return;
  const view = {
    section: activeSection.value,
    listId: activeListId.value,
    todoListId: activeTodoListId.value,
  };
  // Volle opslag: alleen de laatste pagina wordt niet onthouden (LST-0071).
  storageWasFull(() => saveView(user, view, browserStorage));
}

export function useLists() {
  return {
    lists,
    listsKnown,
    activeListId,
    activeSection,
    activeTodoListId,
    activeTodoTab,
    currentList,
    hydrate,
    refreshData,
    reset,
    createNewList,
    renameList,
    deleteList,
    addItem,
    toggleItem,
    renameItem,
    deleteItem,
    clearCompleted,
    reorderItems,
    reorderLists,
    setActiveList,
    setActiveTodoList,
    setActiveSection,
    setActiveTodoTab,
  };
}
