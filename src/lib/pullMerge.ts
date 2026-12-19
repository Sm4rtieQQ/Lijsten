import type { List, ListItem, Task, TodoList } from "../types/app";

/**
 * Een pull rond geparkeerde operaties (LST-0059, §7.3). De server wint,
 * behalve voor de vastgezette sleutels (`pinnedKeys` in `lib/outbox.ts`):
 * daar blijft de lokale versie staan tot de operatie lukt, ook als die er
 * lokaal niet (meer) is. Puur: de invoer wordt niet gewijzigd.
 */

/**
 * De volgorde van `primary`; een id dat alleen in `secondary` staat komt na
 * zijn voorganger daar (of vooraan als die er niet is).
 */
function mergeOrder(
  primary: readonly string[],
  secondary: readonly string[],
): string[] {
  const result = [...primary];
  let anchor = -1;
  for (const id of secondary) {
    const at = result.indexOf(id);
    if (at >= 0) {
      anchor = at;
    } else {
      anchor += 1;
      result.splice(anchor, 0, id);
    }
  }
  return result;
}

/**
 * Per id de serverrij, of de lokale rij als `isPinned(id)`; ontbreekt die
 * kant, dan valt de rij weg. Volgorde van de server, of de lokale volgorde
 * als `localOrder`.
 */
function mergeById<T extends { id: string }>(
  server: readonly T[],
  local: readonly T[],
  isPinned: (id: string) => boolean,
  localOrder = false,
): T[] {
  const serverById = new Map(server.map((row) => [row.id, row]));
  const localById = new Map(local.map((row) => [row.id, row]));
  const serverIds = server.map((row) => row.id);
  const localIds = local.map((row) => row.id);
  const ids = localOrder
    ? mergeOrder(localIds, serverIds)
    : mergeOrder(serverIds, localIds);
  return ids.flatMap((id) => {
    const row = isPinned(id) ? localById.get(id) : serverById.get(id);
    return row ? [row] : [];
  });
}

/**
 * Staat de volgorde van een groep vast (een wachtende reorder), dan houdt elke
 * rij die lokaal bestaat zijn lokale `position`.
 */
function withLocalPosition<T extends { id: string; position: number }>(
  row: T,
  localById: ReadonlyMap<string, T>,
  orderPinned: boolean,
): T {
  const local = localById.get(row.id);
  return orderPinned && local ? { ...row, position: local.position } : row;
}

/** Lijsten met hun items: `list:<id>`, `item:<id>`, `order:<listId>`, `order:lists`. */
export function mergeLists(
  server: readonly List[],
  local: readonly List[],
  pinned: ReadonlySet<string>,
): List[] {
  if (pinned.size === 0) return [...server];
  const localItems = local.flatMap((list) => list.items);
  const localItemById = new Map(localItems.map((item) => [item.id, item]));
  const items: ListItem[] = mergeById(
    server.flatMap((list) => list.items),
    localItems,
    (id) => pinned.has(`item:${id}`),
  ).map((item) =>
    withLocalPosition(item, localItemById, pinned.has(`order:${item.listId}`)),
  );
  return mergeById(
    server,
    local,
    (id) => pinned.has(`list:${id}`),
    pinned.has("order:lists"),
  ).map((list) => ({
    ...list,
    items: items
      .filter((item) => item.listId === list.id)
      .sort((a, b) => a.position - b.position),
  }));
}

/**
 * Taken: `task:<id>` en `order:tasks:<todoListId>`. Een taak uit een takenlijst
 * die lokaal verwijderd is en nog op zijn `todo_list.delete` wacht, komt niet
 * terug (zijn eigen operaties zijn bij die delete geschrapt).
 */
export function mergeTasks(
  server: readonly Task[],
  local: readonly Task[],
  pinned: ReadonlySet<string>,
  localTodoListIds: ReadonlySet<string>,
): Task[] {
  if (pinned.size === 0) return [...server];
  const localById = new Map(local.map((task) => [task.id, task]));
  return mergeById(server, local, (id) => pinned.has(`task:${id}`))
    .filter(
      (task) =>
        !pinned.has(`todo:${task.todoListId}`) ||
        localTodoListIds.has(task.todoListId),
    )
    .map((task) =>
      withLocalPosition(
        task,
        localById,
        pinned.has(`order:tasks:${task.todoListId}`),
      ),
    )
    .sort(
      (a, b) =>
        a.position - b.position || a.createdAt.localeCompare(b.createdAt),
    );
}

/** Takenlijsten: `todo:<id>` en `order:todo_lists`. */
export function mergeTodoLists(
  server: readonly TodoList[],
  local: readonly TodoList[],
  pinned: ReadonlySet<string>,
): TodoList[] {
  if (pinned.size === 0) return [...server];
  return mergeById(
    server,
    local,
    (id) => pinned.has(`todo:${id}`),
    pinned.has("order:todo_lists"),
  );
}
