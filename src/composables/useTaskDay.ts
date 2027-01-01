import {
  computed,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
  type Ref,
} from "vue";

import { NETWORK_ERROR } from "../lib/errorMessages";
import { addDays } from "../lib/localDate";
import { TASK_WINDOW_DAYS } from "../lib/sync";
import { tasksForDay, unassignedTasks } from "../lib/taskSelectors";
import type { Task } from "../types/app";
import { useTasks, type TaskResult } from "./useTasks";
import { useToday } from "./useToday";

/** Melding als een dag buiten het 90-dagenvenster offline opgevraagd wordt. */
export const OLDER_DAY_OFFLINE = "Oudere dagen zijn alleen online te bekijken.";

type OlderDayState = "idle" | "loading" | "error";

interface TaskDay {
  /** De getoonde dag, `YYYY-MM-DD`; begint op vandaag. */
  shownDate: Ref<string>;
  today: Readonly<Ref<string>>;
  isToday: ComputedRef<boolean>;
  goPrev: () => void;
  goNext: () => void;
  goToday: () => void;
  /** Toont een gekozen dag (`Open deze dag` op het Overzicht, LST-0088). */
  showDate: (date: string) => void;
  /** Open taken van de getoonde dag plus wat er die dag is afgerond. */
  dayTasks: ComputedRef<Task[]>;
  /** Niet ingepland: zonder datum, plus open taken van vóór vandaag. */
  unassigned: ComputedRef<Task[]>;
  /**
   * Kan er een taak bij de getoonde dag? Niet op een verleden dag: daar staat
   * alleen wat toen is afgerond, en een open taak met die datum rolt meteen
   * door naar Niet ingepland.
   */
  canAddToShownDay: ComputedRef<boolean>;
  /** Laden van een dag buiten het venster (alleen online). */
  olderState: Ref<OlderDayState>;
  olderMessage: Ref<string | null>;
  addToShownDay: (name: string) => TaskResult;
  addUnassigned: (name: string) => TaskResult;
}

/**
 * Toestand van de Taken-sectie (LST-0041), zonder DOM: welke dag er getoond
 * wordt, wat erop staat, en het laden van dagen buiten het 90-dagenvenster.
 * Niet gedeeld: elke sectie heeft zijn eigen getoonde dag. Roep hem aan in
 * `setup` (de watchers stoppen met de component).
 *
 * De klok (`startClock`) start de component zelf (§5, §8.17).
 *
 * Alles is per takenlijst (LST-0050): de dag, Niet ingepland en het toevoegen
 * gaan over `todoListId`.
 */
export function useTaskDay(todoListId: MaybeRefOrGetter<string>): TaskDay {
  const { tasks, olderDays, addTask, loadTasksForDay } = useTasks();
  const { today } = useToday();

  const shownDate = ref(today.value);
  const isToday = computed(() => shownDate.value === today.value);
  const canAddToShownDay = computed(() => shownDate.value >= today.value);

  // Na middernacht schuift "vandaag" mee; een andere getoonde dag blijft staan.
  watch(today, (next, prev) => {
    if (shownDate.value === prev) shownDate.value = next;
  });

  const goPrev = (): void => {
    shownDate.value = addDays(shownDate.value, -1);
  };
  const goNext = (): void => {
    shownDate.value = addDays(shownDate.value, 1);
  };
  const goToday = (): void => {
    shownDate.value = today.value;
  };
  const showDate = (date: string): void => {
    shownDate.value = date;
  };

  const dayTasks = computed(() =>
    tasksForDay(
      [...tasks.value, ...(olderDays.value[shownDate.value] ?? [])],
      toValue(todoListId),
      shownDate.value,
      today.value,
    ),
  );
  const unassigned = computed(() =>
    unassignedTasks(tasks.value, toValue(todoListId), today.value),
  );

  const olderState = ref<OlderDayState>("idle");
  const olderMessage = ref<string | null>(null);

  // Een dag van vóór het venster staat niet op het apparaat: bij elk bezoek
  // online ophalen. Een antwoord voor een eerder bezoek telt niet mee voor de
  // melding, ook niet als dezelfde dag weer getoond wordt.
  watch(
    shownDate,
    async (date, _previous, onCleanup) => {
      let shown = true;
      onCleanup(() => {
        shown = false; // andere dag, of het scherm is weg
      });
      olderState.value = "idle";
      olderMessage.value = null;
      if (date >= addDays(today.value, -TASK_WINDOW_DAYS)) return;
      olderState.value = "loading";
      const result = await loadTasksForDay(date, () => shown);
      if (!shown) return;
      if (result.ok) {
        olderState.value = "idle";
        return;
      }
      olderState.value = "error";
      olderMessage.value =
        result.error === NETWORK_ERROR ? OLDER_DAY_OFFLINE : result.error;
    },
    { immediate: true },
  );

  return {
    shownDate,
    today,
    isToday,
    goPrev,
    goNext,
    goToday,
    showDate,
    dayTasks,
    unassigned,
    olderState,
    olderMessage,
    canAddToShownDay,
    addToShownDay: (name) =>
      canAddToShownDay.value
        ? addTask({
            todoListId: toValue(todoListId),
            name,
            plannedDate: shownDate.value,
          })
        : { ok: false, error: null },
    addUnassigned: (name) =>
      addTask({ todoListId: toValue(todoListId), name, plannedDate: null }),
  };
}
