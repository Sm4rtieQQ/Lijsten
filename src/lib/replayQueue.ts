import {
  isListItem,
  isTask,
  isTodoList,
  type List,
  type ListItem,
  type Task,
  type TodoList,
} from "../types/app";
import { isParked, type OutboxEntry } from "../types/sync";
import { blockKeys, readyEntries } from "./outbox";

/**
 * De wachtende operaties over de lokale kopie, bij het starten (LST-0089,
 * §7.3). Een wijziging staat eerst in de wachtrij en pas daarna in de kopie;
 * was de opslag toen vol, dan loopt de kopie achter. Zonder dit toont de app de
 * oude stand en bouwt de volgende wijziging daarop voort, over de wachtende
 * heen.
 *
 * - Ook geparkeerde operaties en wat erachter wacht: die stonden al op het
 *   scherm.
 * - Een kopie die de operaties al bevat, blijft precies gelijk.
 * - Puur: er wordt niets opgeslagen en de wachtrij verandert niet, dus dit
 *   werkt ook met een volle opslag.
 */

const isText = (value: unknown): value is string => typeof value === "string";
const isIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isText);

/**
 * Is de inhoud compleet? De opslag controleert alleen de basisvelden. Een
 * onleesbare of onbekende operatie (bv. uit een nieuwere versie) wordt hier
 * overgeslagen en blijft gewoon in de wachtrij staan.
 */
export function isReadable(entry: OutboxEntry): boolean {
  switch (entry.type) {
    case "list.create":
    case "list.update":
      return isText(entry.listId) && isText(entry.title);
    case "list.delete":
      return isText(entry.listId);
    case "list.reorder":
      return isIds(entry.listIds);
    case "item.create":
    case "item.update":
      return isListItem(entry.item);
    case "item.delete":
      return isText(entry.itemId);
    case "item.reorder":
      return isText(entry.listId) && isIds(entry.itemIds);
    case "task.create":
    case "task.update":
      return isTask(entry.task);
    case "task.delete":
      return isText(entry.taskId);
    case "task.reorder":
      return isText(entry.todoListId) && isIds(entry.taskIds);
    case "todo_list.create":
    case "todo_list.update":
      return isTodoList(entry.todoList);
    case "todo_list.delete":
      return isText(entry.todoListId) && isIds(entry.waitForTaskIds ?? []);
    case "todo_list.reorder":
      return isIds(entry.todoListIds);
    default:
      return false;
  }
}

/** De ids die ergens in de wachtrij verwijderd worden: een verwijdering wint altijd. */
function deletedIds(
  queue: readonly OutboxEntry[],
  idOf: (entry: OutboxEntry) => string | null,
): Set<string> {
  return new Set(queue.map(idOf).filter(isText));
}

/** De operaties die geparkeerd zijn of erachter wachten: latere kunnen ze inhalen. */
function heldEntries(queue: readonly OutboxEntry[]): Set<OutboxEntry> {
  const blocked = new Set(queue.filter(isParked).flatMap(blockKeys));
  const waiting = queue.filter((entry) => !isParked(entry));
  const ready = new Set(readyEntries(waiting, blocked));
  return new Set(queue.filter((entry) => !ready.has(entry)));
}

const without = <T extends { id: string }>(
  rows: readonly T[],
  deleted: ReadonlySet<string>,
): T[] => rows.filter((row) => !deleted.has(row.id));

/**
 * De genoemde rijen in de volgorde van `ids`, op de plekken die ze samen al
 * innemen. Een rij die de operatie niet noemt (later gemaakt, of van een ander
 * apparaat) blijft dus staan; een onbekend id telt niet.
 */
function inOrder<T extends { id: string }>(
  rows: readonly T[],
  ids: readonly string[],
): T[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const named = new Set(ids);
  const ordered = [...named].flatMap((id) => byId.get(id) ?? []);
  let next = 0;
  return rows.map((row) => (named.has(row.id) ? ordered[next++]! : row));
}

/** Vervangt een item op zijn plek; ontbreekt het, dan komt het op volgorde van `position`. */
function putItem(items: readonly ListItem[], item: ListItem): ListItem[] {
  if (items.some((i) => i.id === item.id)) {
    return items.map((i) => (i.id === item.id ? item : i));
  }
  const at = items.findIndex((i) => i.position >= item.position);
  return at < 0
    ? [...items, item]
    : [...items.slice(0, at), item, ...items.slice(at)];
}

/**
 * Voegt een lijst toe die niet in de kopie staat: bovenaan, maar onder de
 * lijsten daar die later gemaakt zijn (LST-0127). Die zijn al verstuurd; past
 * alleen het verstuurde in de kopie, dan ontbreekt wat nog wacht. De andere
 * lijsten houden hun volgorde. Een onleesbare tijd telt niet als later.
 */
function putNew<T extends { createdAt: string }>(
  rows: readonly T[],
  row: T,
): T[] {
  const created = Date.parse(row.createdAt);
  const found = rows.findIndex((r) => !(Date.parse(r.createdAt) > created));
  const at = found < 0 ? rows.length : found;
  return [...rows.slice(0, at), row, ...rows.slice(at)];
}

export function replayLists(
  cached: readonly List[],
  queue: readonly OutboxEntry[],
): List[] {
  const operations = queue.filter(isReadable);
  const deletedLists = deletedIds(operations, (entry) =>
    entry.type === "list.delete" ? entry.listId : null,
  );
  const deletedItems = deletedIds(operations, (entry) =>
    entry.type === "item.delete" ? entry.itemId : null,
  );
  let lists = without(cached, deletedLists).map((list) =>
    list.items.some((item) => deletedItems.has(item.id))
      ? { ...list, items: without(list.items, deletedItems) }
      : list,
  );
  /** Bestaat de lijst niet (meer), dan verandert er niets. */
  const changeList = (id: string, change: (list: List) => List): void => {
    lists = lists.map((list) => (list.id === id ? change(list) : list));
  };

  for (const entry of operations) {
    switch (entry.type) {
      case "list.create":
        if (deletedLists.has(entry.listId)) break;
        if (!lists.some((list) => list.id === entry.listId)) {
          lists = putNew(lists, {
            id: entry.listId,
            title: entry.title,
            createdAt: entry.createdAt,
            items: [],
          });
          break;
        }
        // De create kan een latere titel dragen (`compactOutbox`).
        changeList(entry.listId, (list) => ({ ...list, title: entry.title }));
        break;
      case "list.update":
        changeList(entry.listId, (list) => ({ ...list, title: entry.title }));
        break;
      case "list.reorder":
        lists = inOrder(lists, entry.listIds);
        break;
      case "item.create":
      case "item.update": {
        const { item } = entry;
        if (deletedItems.has(item.id)) break;
        changeList(item.listId, (list) => ({
          ...list,
          items: putItem(list.items, item),
        }));
        break;
      }
      case "item.reorder": {
        const position = new Map(entry.itemIds.map((id, index) => [id, index]));
        changeList(entry.listId, (list) => ({
          ...list,
          items: inOrder(list.items, entry.itemIds).map((item) => ({
            ...item,
            position: position.get(item.id) ?? item.position,
          })),
        }));
        break;
      }
    }
  }
  return lists;
}

/**
 * Takenlijsten. Een wijziging van een lijst die niet in de kopie staat, toont
 * hem alsnog (`putNew`): de operatie draagt de hele rij.
 */
export function replayTodoLists(
  cached: readonly TodoList[],
  queue: readonly OutboxEntry[],
): TodoList[] {
  const operations = queue.filter(isReadable);
  const deleted = deletedIds(operations, (entry) =>
    entry.type === "todo_list.delete" ? entry.todoListId : null,
  );
  let todoLists = without(cached, deleted);

  for (const entry of operations) {
    switch (entry.type) {
      case "todo_list.create":
      case "todo_list.update": {
        const { todoList } = entry;
        if (deleted.has(todoList.id)) break;
        todoLists = todoLists.some((list) => list.id === todoList.id)
          ? todoLists.map((list) => (list.id === todoList.id ? todoList : list))
          : putNew(todoLists, todoList);
        break;
      }
      case "todo_list.reorder":
        todoLists = inOrder(todoLists, entry.todoListIds);
        break;
    }
  }
  return todoLists;
}

/**
 * Taken. `belongsInCopy`: hoort een taak die nog niet in de kopie staat daar
 * thuis (open, of afgerond binnen het venster)? Een verwijderde takenlijst
 * neemt de taken mee die er aan het eind in staan. Na de verwijdering komt er
 * niets meer in, dus een taak die verhuisde blijft, ook als zijn verhuizing
 * door samenvoegen achter de verwijdering staat (LST-0092).
 */
export function replayTasks(
  cached: readonly Task[],
  queue: readonly OutboxEntry[],
  belongsInCopy: (task: Task) => boolean,
): Task[] {
  const operations = queue.filter(isReadable);
  const deleted = deletedIds(operations, (entry) =>
    entry.type === "task.delete" ? entry.taskId : null,
  );
  const deletedLists = deletedIds(operations, (entry) =>
    entry.type === "todo_list.delete" ? entry.todoListId : null,
  );
  const held = heldEntries(operations);
  let tasks = without(cached, deleted);

  for (const entry of operations) {
    switch (entry.type) {
      case "task.create":
      case "task.update": {
        const { task } = entry;
        if (deleted.has(task.id)) break;
        if (tasks.some((t) => t.id === task.id)) {
          tasks = tasks.map((t) => (t.id === task.id ? task : t));
        } else if (belongsInCopy(task)) {
          tasks = [...tasks, task];
        }
        break;
      }
      case "task.reorder": {
        // Blijft een reorder hangen, dan kan een latere wijziging van een taak
        // (andere dag of lijst) al verstuurd zijn; die plek is nieuwer. Een
        // reorder zet `updatedAt` niet, een wijziging van de taak wel. Alleen
        // dan: `updatedAt` kan van een apparaat zijn waarvan de klok voorloopt.
        const position = new Map(entry.taskIds.map((id, index) => [id, index]));
        tasks = tasks.map((task) =>
          position.has(task.id) &&
          task.todoListId === entry.todoListId &&
          (!held.has(entry) ||
            Date.parse(task.updatedAt) <= Date.parse(entry.createdAt))
            ? { ...task, position: position.get(task.id)! }
            : task,
        );
        break;
      }
    }
  }
  return tasks.filter((task) => !deletedLists.has(task.todoListId));
}
