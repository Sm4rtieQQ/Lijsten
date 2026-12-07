import { readonly, ref, type Ref } from "vue";

import { localDateString, msUntilNextLocalDay } from "../lib/localDate";

/**
 * Eén reactieve bron voor "vandaag" (LST-0040): de lokale datum
 * `YYYY-MM-DD`. Een app die open blijft mag de dag niet één keer bij het
 * openen vastzetten, want de Niet-ingepland-regel (`unassignedTasks`) hangt
 * eraan. De klok ververst op lokale middernacht en zodra het document weer
 * zichtbaar wordt (`visibilitychange`; timers staan op de achtergrond vaak
 * stil). Patroon van uur-wijzer (UUR-0051).
 *
 * Volgens AGENTS.md §5 start en stopt de component de klok
 * (`onMounted`/`onBeforeUnmount`), niet deze composable: `useToday()` leest
 * alleen de klok en geeft `today` en `startClock` terug (één gedeelde timer).
 */
const today = ref(localDateString());

/** Leest de klok en werkt `today` bij als de dag veranderd is. */
export function refreshToday(now: Date = new Date()): string {
  const next = localDateString(now);
  if (today.value !== next) today.value = next;
  return next;
}

/**
 * Houdt `today` actueel: een timer op de volgende lokale middernacht (telkens
 * opnieuw gezet, nooit een vaste 24 uur: zomertijd) en een controle zodra het
 * document zichtbaar wordt. Geeft de stopfunctie terug.
 */
export function startTodayClock(
  doc: Document | undefined = globalThis.document,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const arm = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      refreshToday();
      arm();
    }, msUntilNextLocalDay(new Date()));
  };

  const onVisibilityChange = (): void => {
    if (doc?.visibilityState !== "visible") return;
    refreshToday();
    // De timer kan op de achtergrond bevroren of verlopen zijn: opnieuw zetten.
    arm();
  };

  arm();
  doc?.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    doc?.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

let subscribers = 0;
let stopShared: (() => void) | null = null;

/**
 * Start de gedeelde klok voor één gebruiker (component): één timer en één
 * `visibilitychange`-listener voor alle gebruikers samen (§11), die stopt als
 * de laatste gebruiker zijn stopfunctie aanroept. Elke nieuwe gebruiker zet de
 * klok opnieuw, zodat een verloren (bevroren) timer niet blijft ontbreken.
 */
function startClock(
  doc: Document | undefined = globalThis.document,
): () => void {
  stopShared?.();
  stopShared = startTodayClock(doc);
  subscribers += 1;
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    subscribers -= 1;
    if (subscribers === 0) {
      stopShared?.();
      stopShared = null;
    }
  };
}

export function useToday(): {
  today: Readonly<Ref<string>>;
  startClock: typeof startClock;
} {
  refreshToday();
  return { today: readonly(today), startClock };
}
