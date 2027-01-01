<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { useParkedDialog } from "../composables/useParkedDialog";
import { useSync, type SyncStatus } from "../composables/useSync";
import { formatDateTime, formatTime } from "../lib/taskFormat";
import UiSpinner from "./ui/UiSpinner.vue";

const { status, lastSyncedAt, queueLength, parked, syncNow } = useSync();

const isSyncing = computed(() => status.value === "syncing");

/**
 * Na 1,5 seconde stabiele status verdwijnt het tekstlabel en blijft alleen de
 * dot over (AGENTS.md §7.4). Dat geldt zowel voor `synced` als voor `error` —
 * één implementatie, geen tweede timer/logica.
 */
const COLLAPSE_AFTER_MS = 1500;
const collapsed = ref(false);
let collapseTimer: ReturnType<typeof setTimeout> | undefined;

watch(
  status,
  (value) => {
    clearTimeout(collapseTimer);
    collapseTimer = undefined;
    collapsed.value = false;
    if (value === "synced" || value === "error") {
      collapseTimer = setTimeout(() => {
        collapsed.value = true;
      }, COLLAPSE_AFTER_MS);
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => clearTimeout(collapseTimer));

/** Tijdens het synchroniseren nooit ingeklapt (dan staat er alleen een spinner). */
const isCollapsed = computed(() => collapsed.value && !isSyncing.value);

const labels: Record<SyncStatus, string> = {
  synced: "Gesynchroniseerd",
  pending: "In wachtrij",
  syncing: "Synchroniseren…",
  error: "Fout bij synchroniseren",
};

const statusLabel = computed(() => labels[status.value]);
const hasParked = computed(() => parked.value.length > 0);
const actionLabel = computed(() => {
  if (hasParked.value) return "Bekijk niet verstuurde wijzigingen";
  return status.value === "error" ? "Probeer opnieuw" : "Synchroniseer nu";
});

/**
 * Een tik synchroniseert meteen, behalve zolang er iets geparkeerd is: dan
 * opent hij het venster met die wijzigingen (LST-0070).
 */
const { showParked } = useParkedDialog();
function onTap(): void {
  if (hasParked.value) showParked.value = true;
  else void syncNow();
}

/**
 * Na het sluiten hoort de focus weer op de pill. De browser doet dat zelf,
 * behalve als de pill dan net synchroniseert (`disabled`): dan zodra hij klaar
 * is, tenzij de gebruiker intussen ergens anders is. Begint er daarna nog een
 * sync, dan raakt de pill de focus weer kwijt en krijgt hij hem opnieuw terug.
 * Elke pill luistert: is de pagina achter het venster verdwenen, dan krijgt de
 * pill van de zichtbare pagina de focus (een verborgen pill kan hem niet
 * krijgen).
 */
const pillEl = ref<HTMLButtonElement | null>(null);
let returnFocus = false;
/** De pill heeft de focus door het sluiten van het venster. */
let returned = false;
// Vóór de DOM-update: daarna is de knop `disabled` en de focus al weg.
watch(isSyncing, (busy) => {
  if (!busy || !returned) return;
  returned = false;
  returnFocus = document.activeElement === pillEl.value;
});
watch(
  [showParked, isSyncing],
  ([open], [wasOpen]) => {
    if (wasOpen && !open) returnFocus = true;
    if (!returnFocus || open || isSyncing.value) return;
    returnFocus = false;
    if (document.activeElement === document.body) {
      pillEl.value?.focus({ preventScroll: true });
    }
    returned = document.activeElement === pillEl.value;
  },
  { flush: "post" },
);

/**
 * Het tijdstip van de laatste sync in de vorm van de taken (`08/12/2026,
 * 14:05`, zonder seconden), of alleen `14:05` als dat vandaag was.
 */
function isToday(iso: string): boolean {
  const date = new Date(iso);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

/**
 * Welke tekst de pill toont als er ruimte genoeg is (`data-form`); de stijl
 * hieronder haalt per vorm weg wat er niet past. Een gesynchroniseerde pill met
 * een datum (een sync van een andere dag) laat het woord weg: dot en datum
 * passen dan op één rij naast `Mijn taken >` op 360px (LST-0068). Bij een fout
 * staat er nooit een tijdstip, in de wachtrij alleen als de laatste sync
 * vandaag was (LST-0076). `aria-label` en tooltip houden altijd alles. Geen
 * `computed`: die onthoudt "vandaag" en klopt na middernacht niet meer.
 */
type Form =
  | "synced-time"
  | "synced-date"
  | "synced-never"
  | "pending-time"
  | "pending"
  | "error"
  | "syncing";

function form(): Form {
  const iso = lastSyncedAt.value;
  const known = !!iso && !Number.isNaN(new Date(iso).getTime());
  const today = known && isToday(iso);
  if (status.value === "pending") return today ? "pending-time" : "pending";
  if (status.value !== "synced") return status.value;
  if (!known) return "synced-never";
  return today ? "synced-time" : "synced-date";
}

function fullTimestamp(iso: string | null): string {
  if (!iso) return "nog niet gesynchroniseerd";
  // Tooltip en schermlezer houden de datum, ook voor vandaag.
  return formatDateTime(iso) || "—";
}

/** Datum of tijd in de pill, of `null` als de vorm er geen heeft. */
function visibleTime(): string | null {
  const iso = lastSyncedAt.value ?? "";
  switch (form()) {
    case "synced-time":
    case "pending-time":
      return formatTime(iso);
    case "synced-date":
      return formatDateTime(iso).slice(0, -visibleClock().length);
    case "synced-never":
      return "—";
    default:
      return null;
  }
}

/** Het deel achter de datum: `, 14:05`. */
function visibleClock(): string {
  return `, ${formatTime(lastSyncedAt.value ?? "")}`;
}

/** Hele zinnen; `Synchroniseren…` heeft zijn leesteken al. */
const tooltip = computed(
  () =>
    `${statusLabel.value}${isSyncing.value ? "" : "."} ` +
    `Laatste sync: ${fullTimestamp(lastSyncedAt.value)}.` +
    (queueLength.value > 0 ? ` ${queueLength.value} in de wachtrij.` : ""),
);

/*
 * Klikzone (§7.4/§9): een transparante rand (`touch-edge` boven/onder,
 * 14px links/rechts) maakt de pill, ook ingeklapt tot alleen de dot (16×18),
 * minstens 44×44 px raakbaar zonder dat hij groter oogt. `touch-grow` groeit mee
 * met een grotere tekstgrootte van de browser, maar krimpt niet mee met een
 * kleinere (LST-0125). De negatieve marge
 * houdt de lay-out gelijk en `bg-clip-padding` houdt de achtergrond binnen de
 * rand. Maten = zichtbare maat + 2 × de rand.
 *
 * In het overzicht ligt de accountknop over de bovenkant van die rand. Een
 * tweede klikvlak, iets lager, houdt de pill ook daar 44px hoog (LST-0140).
 * Uitgeklapt ligt het rechts, met `touch` even breed als het klikvlak van de
 * accountknop (LST-0145). Het hangt aan de wortel (`relative`): binnen de knop zou
 * `overflow-hidden` het afknippen.
 * `touch-drop` en `z-1`: met een heel kleine letter blijft het vlak onder de
 * accountknop beginnen en ligt het boven de rand van de eerste kaart (LST-0149).
 */
const pill = [
  "after:absolute after:top-1/2 after:z-1 after:mt-touch-drop after:h-touch after:w-touch-grow group-data-[collapsed=false]:after:right-0 group-data-[collapsed=false]:after:w-touch after:-translate-y-1/2 after:content-['']",
  "-mx-[14px] -my-touch-edge inline-flex min-h-touch-grow max-w-sync-pill min-w-0 items-center overflow-hidden rounded-pill border-x-[14px] border-y-touch-edge border-transparent bg-clip-padding px-[7px] py-0 text-xs font-semibold text-muted",
  "[transition:min-width_0.3s_ease,min-height_0.3s_ease,max-width_0.3s_ease,padding_0.3s_ease,background-color_0.18s_ease,color_0.18s_ease]",
  "disabled:cursor-default disabled:px-1 focus-visible:outline-offset-[-13px]",
  "group-data-[status=synced]:bg-positive-soft group-data-[status=synced]:text-positive",
  "group-data-[status=pending]:bg-warning-soft group-data-[status=pending]:text-warning",
  "group-data-[status=error]:bg-negative-soft group-data-[status=error]:text-negative",
  // Ingeklapt: alleen de dot, in een pill van 16×18 zichtbaar.
  "group-data-[collapsed=true]:max-w-[46px] group-data-[collapsed=true]:min-w-touch-grow group-data-[collapsed=true]:justify-center group-data-[collapsed=true]:p-0",
  // Te weinig ruimte voor de laatste tekst: ook alleen de dot.
  "group-data-[form=synced-time]:@max-pill-time:min-w-touch-grow group-data-[form=synced-time]:@max-pill-time:justify-center group-data-[form=synced-time]:@max-pill-time:p-0",
  "group-data-[form=synced-date]:@max-pill-date:min-w-touch-grow group-data-[form=synced-date]:@max-pill-date:justify-center group-data-[form=synced-date]:@max-pill-date:p-0",
  "group-data-[form=synced-never]:@max-pill-synced:min-w-touch-grow group-data-[form=synced-never]:@max-pill-synced:justify-center group-data-[form=synced-never]:@max-pill-synced:p-0",
  "group-data-[form=pending-time]:@max-pill-pending:min-w-touch-grow group-data-[form=pending-time]:@max-pill-pending:justify-center group-data-[form=pending-time]:@max-pill-pending:p-0",
  "group-data-[form=pending]:@max-pill-pending:min-w-touch-grow group-data-[form=pending]:@max-pill-pending:justify-center group-data-[form=pending]:@max-pill-pending:p-0",
];

const dot =
  "size-1 flex-none rounded-pill bg-positive group-data-[status=error]:bg-negative group-data-[status=pending]:bg-warning-dot";

const fades =
  "ml-[5px] flex-none whitespace-nowrap transition-[max-width,margin-left,opacity] duration-300 ease-[ease] group-data-[collapsed=true]:ml-0 group-data-[collapsed=true]:max-w-0 group-data-[collapsed=true]:opacity-0";

/*
 * Te weinig ruimte (LST-0115, LST-0124): de pill toont minder in plaats van
 * tekst af te knippen of over de knop ernaast te vallen. De wortel is een
 * container zo breed als de vrije ruimte in de rij, en elke grens is een token
 * in `ch`: de browser kiest de vorm zelf, bij elke lettergrootte en na elke
 * draai, zonder te meten in code. Wat niet past verdwijnt alleen uit beeld
 * (`sr-only`), zodat de schermlezer een nieuwe stand nog voorleest. De laatste
 * tekst wordt 0px breed: zijn regelhoogte houdt de pill met alleen de dot even
 * hoog als de ingeklapte. Een fout houdt zijn woorden en eindigt op `…`.
 */
const label = [
  `${fades} max-w-sync-label`,
  "group-data-[form=synced-time]:@max-pill-synced-time:sr-only",
  "group-data-[form=synced-never]:@max-pill-synced:ml-0 group-data-[form=synced-never]:@max-pill-synced:w-0 group-data-[form=synced-never]:@max-pill-synced:overflow-hidden",
  "group-data-[form=pending-time]:@max-pill-pending:ml-0 group-data-[form=pending-time]:@max-pill-pending:w-0 group-data-[form=pending-time]:@max-pill-pending:overflow-hidden",
  "group-data-[form=pending]:@max-pill-pending:ml-0 group-data-[form=pending]:@max-pill-pending:w-0 group-data-[form=pending]:@max-pill-pending:overflow-hidden",
  "group-data-[form=error]:@max-pill-error:min-w-0 group-data-[form=error]:@max-pill-error:shrink group-data-[form=error]:@max-pill-error:overflow-hidden group-data-[form=error]:@max-pill-error:text-ellipsis",
];
const time = [
  `${fades} relative max-w-sync-time overflow-hidden text-xs text-muted`,
  "group-data-[form=synced-never]:@max-pill-synced-never:sr-only",
  "group-data-[form=pending-time]:@max-pill-pending-time:sr-only",
  "group-data-[form=synced-time]:@max-pill-time:ml-0 group-data-[form=synced-time]:@max-pill-time:w-0",
  "group-data-[form=synced-date]:@max-pill-date:ml-0 group-data-[form=synced-date]:@max-pill-date:w-0",
];

const ariaLabel = computed(
  () =>
    `${statusLabel.value}. ${actionLabel.value}. Laatste synchronisatie: ` +
    `${fullTimestamp(lastSyncedAt.value)}.`,
);
</script>

<template>
  <div
    class="group @container relative flex min-w-0 flex-1 justify-end text-xs font-semibold"
    :data-status="status"
    :data-form="form()"
    :data-collapsed="isCollapsed ? 'true' : 'false'"
    aria-live="polite"
  >
    <button
      ref="pillEl"
      :class="pill"
      type="button"
      :disabled="isSyncing"
      :title="tooltip"
      :aria-label="ariaLabel"
      :aria-haspopup="hasParked ? 'dialog' : undefined"
      @click="onTap"
    >
      <!-- Bezig: alleen een spinner. -->
      <UiSpinner v-if="isSyncing" />
      <!-- Niet bezig: gekleurde dot + status. -->
      <template v-else>
        <span :class="dot" data-testid="sync-dot" aria-hidden="true" />
        <span
          v-if="form() !== 'synced-date'"
          :class="label"
          data-testid="sync-label"
          >{{ statusLabel }}</span
        >
        <span v-if="visibleTime()" :class="time" data-testid="sync-time"
          >{{ visibleTime()
          }}<span
            v-if="form() === 'synced-date'"
            class="@max-pill-date-time:sr-only"
            data-testid="sync-clock"
            >{{ visibleClock() }}</span
          ></span
        >
      </template>
    </button>
  </div>
</template>
