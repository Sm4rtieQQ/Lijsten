import {
  computed,
  onScopeDispose,
  shallowRef,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
} from "vue";

import { changedByPull, type PullChanges } from "../lib/calendar";
import { useTasks } from "./useTasks";
import { useToday } from "./useToday";

/** Zo lang houdt wat een synchronisatie veranderde zijn tint. */
export const CHANGED_TINT_MS = 2000;

interface ChangedTint {
  /** De dagen die nu getint zijn, `YYYY-MM-DD`. */
  changedDays: ComputedRef<readonly string[]>;
  unassignedChanged: ComputedRef<boolean>;
  changedTaskIds: ComputedRef<readonly string[]>;
}

/**
 * Wat de laatste pull in één takenlijst veranderde, twee seconden lang
 * (LST-0087). Alleen zolang de kalender zichtbaar is (`active`): een pull van
 * daarvoor tint niet alsnog. Verbergen, unmounten en uitloggen stoppen de tint
 * meteen. Een volgende pull met wijzigingen neemt de tint over en begint
 * opnieuw te tellen; een pull zonder wijzigingen laat hem gewoon aflopen.
 */
export function useChangedTint(
  todoListId: MaybeRefOrGetter<string>,
  active: MaybeRefOrGetter<boolean>,
): ChangedTint {
  const { lastPull } = useTasks();
  const { today } = useToday();

  const changes = shallowRef<PullChanges | null>(null);
  let timer: ReturnType<typeof setTimeout> | null = null;

  function clear(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    changes.value = null;
  }

  watch(lastPull, (pull) => {
    if (!pull) {
      clear(); // uitgelogd of een andere gebruiker
      return;
    }
    if (!toValue(active)) return;
    const next = changedByPull(
      pull.before,
      pull.after,
      toValue(todoListId),
      today.value,
    );
    if (!next.days.length && !next.unassigned && !next.taskIds.length) return;
    clear();
    changes.value = next;
    timer = setTimeout(clear, CHANGED_TINT_MS);
  });
  // Verborgen, of een andere takenlijst: wat er getint was geldt niet meer.
  watch([() => toValue(active), () => toValue(todoListId)], clear);
  onScopeDispose(clear);

  return {
    changedDays: computed(() => changes.value?.days ?? []),
    unassignedChanged: computed(() => changes.value?.unassigned ?? false),
    changedTaskIds: computed(() => changes.value?.taskIds ?? []),
  };
}
