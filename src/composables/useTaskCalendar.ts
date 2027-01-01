import {
  computed,
  ref,
  toValue,
  watch,
  type ComputedRef,
  type MaybeRefOrGetter,
  type Ref,
} from "vue";

import type { WeekGridDay } from "../components/ui/UiWeekGrid.vue";
import {
  CALENDAR_DAYS,
  calendarDays,
  dayMarks,
  earliestPage,
} from "../lib/calendar";
import {
  formatCalendarCell,
  formatCalendarDay,
  formatCalendarDayLabel,
  formatCalendarRange,
} from "../lib/taskFormat";
import { tasksForDay, unassignedTasks } from "../lib/taskSelectors";
import type { Task } from "../types/app";
import { useTasks } from "./useTasks";
import { useToday } from "./useToday";

interface TaskCalendar {
  today: Readonly<Ref<string>>;
  /** De gekozen dag, `YYYY-MM-DD`; `null` = Niet ingepland. Begint op vandaag. */
  selectedDay: Readonly<Ref<string | null>>;
  /** De 35 dagen van de getoonde pagina, klaar voor `UiWeekGrid`. */
  days: ComputedRef<WeekGridDay[]>;
  /** De periode van de pagina: `28 dec – 31 jan 2027`. */
  rangeTitle: ComputedRef<string>;
  /** Is er een oudere pagina die het apparaat helemaal kent? */
  canGoBack: ComputedRef<boolean>;
  /** Vijf weken terug; doet niets op de oudste pagina. */
  goBack: () => void;
  /** Vijf weken verder, zonder grens. */
  goAhead: () => void;
  selectDay: (date: string) => void;
  selectUnassigned: () => void;
  /** Open taken van de gekozen dag plus wat er die dag is afgerond. */
  dayTasks: ComputedRef<Task[]>;
  /** Niet ingepland: zonder datum, plus open taken van vóór vandaag. */
  unassigned: ComputedRef<Task[]>;
  /** Deze week getoond en vandaag gekozen? */
  isHome: ComputedRef<boolean>;
  goHome: () => void;
}

/**
 * Toestand van de kalender van één takenlijst (LST-0086), zonder DOM: welke
 * vijf weken er getoond worden, wat er per dag staat en welke dag gekozen is.
 * Bladeren laat de keuze staan. Niet gedeeld, net als `useTaskDay`: roep hem
 * aan in `setup`; de klok (`startClock`) start de component zelf (§5, §8.17).
 *
 * Leest alleen `tasks`, dezelfde cache als "Per dag", en haalt niets op: de
 * oudste pagina valt binnen het 90-dagenvenster, dus alles werkt offline. Tot
 * de taken een keer zijn opgehaald (`tasksKnown`, LST-0077) blijven de dagen
 * zonder aantal of vinkje: wat er staat is dan niet alles.
 *
 * `changedDays`: de dagen die een synchronisatie net wijzigde
 * (`useChangedTint`).
 */
export function useTaskCalendar(
  todoListId: MaybeRefOrGetter<string>,
  changedDays: MaybeRefOrGetter<readonly string[]>,
): TaskCalendar {
  const { tasks, tasksKnown } = useTasks();
  const { today } = useToday();

  /** 0 = vanaf deze week, negatief = terug (`calendarDays`). */
  const page = ref(0);
  const selectedDay = ref<string | null>(today.value);

  // Na middernacht schuift "vandaag" mee; een andere keuze blijft staan. De
  // pagina telt vanzelf vanaf de nieuwe week. Wat daardoor voorbij de oudste
  // toegestane pagina ligt, is niet meer te bereiken: de pagina gaat naar die
  // oudste, een gekozen dag van ervoor naar vandaag.
  watch(today, (next, prev) => {
    const oldest = earliestPage(next);
    page.value = Math.max(page.value, oldest);
    const day = selectedDay.value;
    if (day === null) return;
    if (day === prev || day < calendarDays(next, oldest)[0]!) {
      selectedDay.value = next;
    }
  });

  const marks = computed(() =>
    dayMarks(tasks.value, toValue(todoListId), today.value),
  );
  const dates = computed(() => calendarDays(today.value, page.value));
  const days = computed(() =>
    dates.value.map((date): WeekGridDay => {
      const known = tasksKnown.value;
      const { open, done } = (known && marks.value.get(date)) || {
        open: 0,
        done: 0,
      };
      return {
        date,
        text: formatCalendarCell(date),
        label: known
          ? formatCalendarDayLabel(date, today.value, open, done)
          : formatCalendarDay(date, today.value),
        open,
        done,
        today: date === today.value,
        past: date < today.value,
        changed: toValue(changedDays).includes(date),
      };
    }),
  );
  const rangeTitle = computed(() =>
    formatCalendarRange(
      dates.value[0]!,
      dates.value[CALENDAR_DAYS - 1]!,
      today.value,
    ),
  );

  const canGoBack = computed(() => page.value > earliestPage(today.value));
  const goBack = (): void => {
    if (canGoBack.value) page.value -= 1;
  };
  const goAhead = (): void => {
    page.value += 1;
  };

  const selectDay = (date: string): void => {
    selectedDay.value = date;
  };
  const selectUnassigned = (): void => {
    selectedDay.value = null;
  };

  const dayTasks = computed(() =>
    selectedDay.value === null
      ? []
      : tasksForDay(
          tasks.value,
          toValue(todoListId),
          selectedDay.value,
          today.value,
        ),
  );
  const unassigned = computed(() =>
    unassignedTasks(tasks.value, toValue(todoListId), today.value),
  );

  const isHome = computed(
    () => page.value === 0 && selectedDay.value === today.value,
  );
  const goHome = (): void => {
    page.value = 0;
    selectedDay.value = today.value;
  };

  return {
    today,
    selectedDay,
    days,
    rangeTitle,
    canGoBack,
    goBack,
    goAhead,
    selectDay,
    selectUnassigned,
    dayTasks,
    unassigned,
    isHome,
    goHome,
  };
}
