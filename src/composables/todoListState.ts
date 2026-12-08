import { ref, type Ref } from "vue";

import type { TodoList } from "../types/app";

/**
 * De takenlijsten van de gebonden gebruiker (LST-0050). `useTodoLists`
 * beheert ze; `useTasks` leest ze om een taak alleen in een bestaande lijst
 * toe te laten. Een eigen module, zodat er geen circulaire import ontstaat
 * (`useTodoLists` gebruikt `useTasks`).
 */
export const todoLists: Ref<TodoList[]> = ref([]);

/**
 * Zijn de takenlijsten van deze gebruiker op dit apparaat bekend: er is een
 * cache, of een pull is gelukt (ook zonder `todo_lists`-tabel)? Een leeg
 * apparaat vóór de eerste sync weet nog niet of er lijsten zijn.
 */
export const todoListsKnown: Ref<boolean> = ref(false);
