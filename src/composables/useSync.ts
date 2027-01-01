import { ref, type Ref } from "vue";

import {
  discardedCreations,
  discardEntry,
  discardsLater,
  nextRetryAttempt,
  pinnedKeys,
} from "../lib/outbox";
import { flushOutbox, backoffMs, type FlushResult } from "../lib/sync";
import { withFlushLock } from "../lib/flushLock";
import { ID_MIGRATION_FAILED, migrateLocalIds } from "../lib/idMigration";
import { appendAuthLog } from "../lib/authLog";
import { toUserFacingError, NETWORK_ERROR } from "../lib/errorMessages";
import {
  loadSyncMeta,
  saveSyncMeta,
  loadQueue,
  loadTaskQueue,
  saveQueue,
  saveTaskQueue,
  browserStorage,
  queueKey,
  syncMetaKey,
  taskQueueKey,
} from "../lib/storage";
import { supabase } from "../lib/supabase";
import {
  hasFailed,
  isParked,
  type OutboxEntry,
  type QueueKind,
} from "../types/sync";

export type SyncStatus = "synced" | "pending" | "syncing" | "error";

/**
 * Haalt de server binnen in de lokale state. Geeft een leesbare NL-fout terug,
 * of `null` bij succes (of als er niets te halen viel). Wordt door `useLists`
 * geregistreerd; zo kent deze module de lijst-data niet (geen circulaire import).
 * `afterDiscard`: er is een geparkeerde operatie weggegooid (LST-0070); ook wat
 * normaal buiten de pull valt (`olderDays`) moet terug naar de server.
 */
type Puller = (afterDiscard: boolean) => Promise<string | null>;

/**
 * Haalt lokaal weg wat met het weggooien verdwijnt (`discardedCreations`,
 * LST-0070). Bleef het tot de pull staan, dan kon de gebruiker er offline nog
 * iets in zetten dat de server ook weer weigert.
 */
type Dropper = (keys: ReadonlySet<string>) => void;

/**
 * Per wachtrij: mag zijn pull na de flush (niets meer te versturen, alleen
 * nog geparkeerde operaties of wat erachter wacht; LST-0059)?
 * `clean`: niets gefaald of geparkeerd (taken die op de `tasks`-tabel wachten,
 * LST-0039, tellen niet als fout).
 */
interface FlushOutcome {
  lists: boolean;
  tasks: boolean;
  clean: boolean;
}

const NOT_FLUSHED: FlushOutcome = { lists: false, tasks: false, clean: false };

/**
 * Sync-status + scheduler (singleton-state).
 *
 * Statussen (zie AGENTS.md §7.4):
 * - `synced`:   outbox leeg, geen fouten — alles gesynchroniseerd.
 * - `pending`:  outbox heeft openstaande (niet gefaalde) operaties.
 * - `syncing`:  een flush of pull draait op dit moment.
 * - `error`:    een operatie of de pull is mislukt (de outbox wordt met
 *               backoff herhaald; de pull bij de volgende sync), of er staan
 *               geparkeerde operaties in de outbox (#10).
 *
 * Er zijn twee wachtrijen (LST-0039): lijsten (`lijstjes:queue:<userId>`) en
 * taken (`lijstjes:task-queue:<userId>`). Beide gaan onder hetzelfde
 * verzendslot, eerst de lijsten en dan de taken; een fout in de ene houdt de
 * andere niet op (FIFO geldt per wachtrij). De pill, de wachtrijlengte en het
 * uitloggen tellen ze samen. Elke wachtrij laat alleen zijn eigen pull wachten.
 *
 * Er zijn twee soorten synchroniseren:
 * - `runFlush`: alleen de outbox pushen. Automatisch na elke mutatie en bij
 *   retry/backoff of het `online`-event.
 * - `syncWithServer`: pushen **en** daarna de server binnenhalen. Voor alles
 *   wat de gebruiker als "synchroniseren" ziet: de pill, terugkeren naar de
 *   app, het opstarten en de swipe omlaag.
 */
const status: Ref<SyncStatus> = ref("synced");
const lastSyncedAt: Ref<string | null> = ref(null);
const lastError: Ref<string | null> = ref(null);
const queueLength: Ref<number> = ref(0);
/** De geparkeerde operaties van beide wachtrijen, voor het venster (LST-0070). */
const parked: Ref<OutboxEntry[]> = ref([]);
/** De `opId`'s daarvan die bij weggooien latere wijzigingen meenemen. */
const parkedWithLater: Ref<ReadonlySet<string>> = ref(new Set());

/** Zo lang na de laatste wijziging wordt de outbox verstuurd (§7.3). */
export const FLUSH_DEBOUNCE_MS = 30_000;
/** Uiterlijk zo lang na de eerste nog niet verstuurde wijziging (§7.3). */
export const MAX_FLUSH_WAIT_MS = 120_000;
/** De automatische pull bij terugkeren hooguit één keer per… (§7.4). */
export const AUTO_PULL_MIN_INTERVAL_MS = 30_000;

let boundUser: string | null = null;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** Tijdstip van de eerste wijziging die nog op verzending wacht. */
let firstPendingAt: number | null = null;
/** Start van de laatste volledige sync (voor de pull-begrenzing). */
let lastFullSyncStartedAt: number | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let pulling = false;
/** Fout van de laatste pull; houdt de pill rood tot de volgende sync. */
let pullError: string | null = null;
let flushInFlight: Promise<FlushOutcome> | null = null;
/** Probeert de lopende flush ook de geparkeerde operaties opnieuw (#10)? */
let flushInFlightRetriesParked = false;
let syncInFlight: Promise<void> | null = null;
/** Wachtrijen waaruit iets is weggegooid sinds hun laatste pull (LST-0070). */
const discardedFrom = new Set<QueueKind>();
/** De pulls per wachtrij, in volgorde van registreren (taken: `useTasks`, dan `useTodoLists`). */
const pullers: Record<QueueKind, Puller[]> = { lists: [], tasks: [] };
/** Wat na het weggooien lokaal opruimt, per wachtrij (LST-0070). */
const droppers: Record<QueueKind, Dropper[]> = { lists: [], tasks: [] };
/** Luisteraars op het wisselen van gebruiker (`useTasks`, LST-0039). */
const userListeners = new Set<(userId: string | null) => void>();
/** Navigatie is als offline bekend (`navigator.onLine === false`): status forceren
 *  op error en niet eens proberen te flushen (fast-path voor de D6-fix). */
let offlineMode = false;
let connectivityRegistered = false;

/**
 * Eénmalig (module-singleton) online/offline-luisteraars.
 * - `offline`: de groene pill mag niet 'synced' blijven claimen als het netwerk
 *   wegvalt — direct naar `error`.
 * - `online`: direct opnieuw flushen zodat de wachtrij zo snel mogelijk leegloopt
 *   (zonder te wachten op de volgende mutatie of tabblad-wissel).
 */
function registerConnectivityListeners(): void {
  if (typeof window === "undefined" || connectivityRegistered) return;
  connectivityRegistered = true;
  window.addEventListener("offline", () => {
    offlineMode = true;
    status.value = "error";
    lastError.value = NETWORK_ERROR;
  });
  window.addEventListener("online", () => {
    offlineMode = false;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (boundUser) void runFlush();
  });
}
registerConnectivityListeners();

let storageListenerRegistered = false;

/**
 * Andere tabbladen/instanties delen de outbox (§7.3). Het `storage`-event komt
 * alleen in de *andere* tabbladen binnen: verstuurt of wijzigt tabblad A de
 * wachtrij, dan volgen de wachtrijlengte en de pill in tabblad B meteen.
 */
function registerStorageListener(): void {
  if (typeof window === "undefined" || storageListenerRegistered) return;
  storageListenerRegistered = true;
  window.addEventListener("storage", (event: StorageEvent) => {
    const userId = boundUser;
    if (!userId) return;
    // `key === null`: localStorage.clear() in een ander tabblad.
    if (
      event.key === null ||
      event.key === queueKey(userId) ||
      event.key === taskQueueKey(userId)
    ) {
      refreshStatus();
    }
    if (event.key === null || event.key === syncMetaKey(userId)) {
      const meta = loadSyncMeta(userId, browserStorage);
      if (meta.lastSyncedAt) lastSyncedAt.value = meta.lastSyncedAt;
    }
  });
}
registerStorageListener();

/**
 * Registreert een pull van een wachtrij (eenmalig, bij het laden van de
 * module): `useLists` voor de lijsten; `useTasks` en `useTodoLists` voor de
 * taakwachtrij (LST-0050). Een wachtrij kan meerdere pulls hebben; ze lopen in
 * volgorde van registreren. Dezelfde functie telt één keer; `null` wist de
 * pulls van die wachtrij (voor de specs). `drop` ruimt na het weggooien van een
 * geparkeerde create lokaal op.
 */
export function registerPuller(
  fn: Puller | null,
  kind: QueueKind = "lists",
  drop?: Dropper,
): void {
  if (fn === null) {
    pullers[kind] = [];
    droppers[kind] = [];
  } else if (!pullers[kind].includes(fn)) {
    pullers[kind].push(fn);
    if (drop) droppers[kind].push(drop);
  }
}

/** De gebruiker voor wie nu gesynchroniseerd wordt (of `null`). */
export function getSyncUser(): string | null {
  return boundUser;
}

/**
 * Luistert naar het wisselen van gebruiker (`bindSyncUser`), zodat `useTasks`
 * zonder eigen aanroep in `App.vue` zijn cache laadt of leegt (LST-0039).
 * Geeft een functie terug die het luisteren stopt.
 */
export function onSyncUserChange(
  listener: (userId: string | null) => void,
): () => void {
  userListeners.add(listener);
  return () => userListeners.delete(listener);
}

/** Beide wachtrijen van een gebruiker (lijsten eerst). */
function loadAllQueues(userId: string): OutboxEntry[] {
  return [
    ...loadQueue(userId, browserStorage),
    ...loadTaskQueue(userId, browserStorage),
  ];
}

/** Bindt de huidige gebruiker; bij wisselen wordt alle sync-state gereset. */
export function bindSyncUser(userId: string | null): void {
  // Vóór alles wat de opslag leest: lokale ids die geen UUID zijn repareren
  // (LST-0054). Best effort: een volle opslag mag het binden niet breken.
  if (userId) {
    try {
      migrateLocalIds(userId, browserStorage);
    } catch {
      // Volgende start opnieuw (idempotent). Wel zichtbaar maken in de
      // diagnoselog (`lijstjesAuthLog()`), anders blijft dit stil (LST-0058).
      appendAuthLog(ID_MIGRATION_FAILED, false);
    }
  }
  boundUser = userId;
  // Leg 'offline' ook bij koud starten vast (het offline-event was dan al voorbij).
  offlineMode = typeof navigator !== "undefined" && navigator.onLine === false;
  cancelScheduledFlush();
  lastFullSyncStartedAt = null;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  status.value = "synced";
  lastError.value = null;
  pullError = null;
  discardedFrom.clear();
  if (userId) {
    const meta = loadSyncMeta(userId, browserStorage);
    lastSyncedAt.value = meta.lastSyncedAt;
    queueLength.value = loadAllQueues(userId).length;
    refreshStatus();
  } else {
    lastSyncedAt.value = null;
    queueLength.value = 0;
    parked.value = [];
    parkedWithLater.value = new Set();
  }
  for (const listener of userListeners) listener(userId);
}

function refreshStatus(): void {
  // Beide wachtrijen. Taken die op de `tasks`-tabel wachten (LST-0039) zijn
  // niet gemarkeerd: In wachtrij (amber), nooit rood.
  const queue = boundUser ? loadAllQueues(boundUser) : [];
  // Ook offline: daar kan de gebruiker ook iets weggooien (LST-0070).
  parked.value = queue.filter(isParked);
  parkedWithLater.value = new Set(
    parked.value.flatMap(({ opId }) =>
      discardsLater(queue, opId) ? [opId] : [],
    ),
  );
  // Offline (fast-path): de status is 'error' en mag niet terugvallen naar
  // 'pending'/'synced' op basis van de (nog onverzonden) outbox.
  if (offlineMode) {
    status.value = "error";
    return;
  }
  queueLength.value = queue.length;
  if (queue.some(hasFailed) || pullError) {
    status.value = "error";
    return;
  }
  if (pulling) {
    status.value = "syncing";
    return;
  }
  if (queue.length > 0) {
    status.value = flushing ? "syncing" : "pending";
    return;
  }
  status.value = "synced";
}

/** Wordt door `useLists` aangeroepen na elke mutatie (outbox groeide). */
export function markDirty(): void {
  refreshStatus();
  scheduleFlush();
}

/**
 * Versturen 30 s na de laatste wijziging (§7.3): elke wijziging start de timer
 * opnieuw, zodat een reeks wijzigingen samen vertrekt. Bij doorlopend bewerken
 * wordt er uiterlijk 2 min na de eerste nog niet verstuurde wijziging gestuurd.
 */
function scheduleFlush(): void {
  const now = Date.now();
  if (firstPendingAt === null) firstPendingAt = now;
  const untilMaxWait = firstPendingAt + MAX_FLUSH_WAIT_MS - now;
  const delay = Math.max(0, Math.min(FLUSH_DEBOUNCE_MS, untilMaxWait));
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void runFlush();
  }, delay);
}

/** Een geplande verzending vervalt (er wordt nu meteen verstuurd). */
function cancelScheduledFlush(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  firstPendingAt = null;
}

/**
 * Nu meteen versturen, zonder de wachttijd af te wachten (app naar de
 * achtergrond, `online`). Alleen pushen, geen pull.
 */
export function flushNow(): Promise<boolean> {
  return runFlush().then((outcome) => outcome.lists && outcome.tasks);
}

/**
 * Vóór het uitloggen alles versturen: uitloggen wist de outbox (§7.1). `true`
 * = er staat niets meer in de wachtrij en uitloggen is veilig; `false` = er
 * blijven wijzigingen achter (offline of fout) — de UI vraagt dan bevestiging.
 */
export async function flushBeforeSignOut(): Promise<boolean> {
  const userId = boundUser;
  if (!userId) return true;
  // Beide wachtrijen: uitloggen wist ook de taakwachtrij (LST-0039).
  if (loadAllQueues(userId).length === 0) return true;
  // Laatste kans: ook de geparkeerde operaties nog één keer (#10). Blijven ze
  // geparkeerd, dan tellen ze als niet-verstuurde wijzigingen.
  await runFlush(true);
  return loadAllQueues(userId).length === 0;
}

/**
 * De automatische pull bij terugkeren naar de app/het tabblad: hooguit één
 * keer per 30 s (gerekend vanaf de vorige volledige sync, ook een handmatige).
 * De pill en de swipe gebruiken `syncWithServer` en zijn niet begrensd.
 */
export function syncWithServerIfStale(): Promise<void> {
  if (
    lastFullSyncStartedAt !== null &&
    Date.now() - lastFullSyncStartedAt < AUTO_PULL_MIN_INTERVAL_MS
  ) {
    return Promise.resolve();
  }
  return syncWithServer();
}

/**
 * Pusht de outbox. Loopt er al een flush, dan wacht de aanroeper op díe flush
 * (geen tweede tegelijk). `true` = de outbox is nu leeg en er is verbinding.
 *
 * Over tabbladen heen verstuurt er ook maar één tegelijk (`withFlushLock`):
 * een tweede tabblad wacht op het slot en leest de wachtrij daarna opnieuw
 * (`flushOutbox` laadt hem zelf), dus een al verstuurde operatie gaat niet
 * nog eens.
 *
 * `retryParked` (#10): ook de geparkeerde operaties opnieuw proberen. Loopt
 * er al een flush zonder, dan volgt er daarna nog één mét.
 */
function runFlush(retryParked = false): Promise<FlushOutcome> {
  if (flushInFlight) {
    if (!retryParked || flushInFlightRetriesParked) return flushInFlight;
    return flushInFlight.then(() => runFlush(true));
  }
  flushInFlightRetriesParked = retryParked;
  flushInFlight = lockedFlush(retryParked).finally(() => {
    flushInFlight = null;
    flushInFlightRetriesParked = false;
  });
  return flushInFlight;
}

function lockedFlush(retryParked: boolean): Promise<FlushOutcome> {
  const userId = boundUser;
  if (!userId || !supabase) return Promise.resolve(NOT_FLUSHED);
  return withFlushLock(userId, () =>
    // Gebruiker gewisseld terwijl we op het slot wachtten: niets versturen.
    boundUser === userId ? doFlush(retryParked) : Promise.resolve(NOT_FLUSHED),
  );
}

/** Een lege taakwachtrij hoeft niet langs `flushOutbox`. */
const EMPTY_TASK_FLUSH: FlushResult = {
  ok: true,
  error: null,
  syncedCount: 0,
  queuedCount: 0,
  parkedCount: 0,
  missingTable: false,
  queue: [],
};

async function doFlush(retryParked: boolean): Promise<FlushOutcome> {
  if (!boundUser || !supabase) return NOT_FLUSHED;
  // Deze flush neemt alles mee wat nu in de outbox staat; een geplande
  // verzending is dan overbodig. Wijzigingen tijdens de flush plannen opnieuw.
  cancelScheduledFlush();
  // Offline bekend (DevTools-'Offline', vliegtuigmodus, écht geen netwerk):
  // niet eens proberen te flushen — meteen 'error'. Een hangende request kan
  // hierdoor nooit meer de spinner blokkeren (D6-fix); het 'online'-event
  // start daarna automatisch opnieuw.
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    offlineMode = true;
    status.value = "error";
    lastError.value = NETWORK_ERROR;
    return NOT_FLUSHED;
  }
  const userId = boundUser;
  flushing = true;
  status.value = "syncing";
  let cleared = false;

  // `flushOutbox` mag nooit rejecten, maar dit is het vangnet (D3): mocht er
  // tóch een onverwerkte fout doorheen komen, dan krijgen we een leesbare
  // NL-fout + error-status, en `flushing` komt in `finally` altijd vrij — de
  // status blijft nooit hangen op `syncing`.
  try {
    // Eerst de lijsten, dan de taken (LST-0039), allebei binnen dit slot. Een
    // fout in de ene wachtrij houdt de andere niet op.
    const lists = await flushOutbox(userId, supabase, browserStorage, {
      retryParked,
    });
    // Uitgelogd of gewisseld tijdens het versturen: dit resultaat hoort bij
    // een andere gebruiker. Niets aan de status, meta of retry van de nieuwe
    // gebruiker veranderen. Heeft een ander tabblad de opslag gewist, dan ook
    // niets meer voor deze gebruiker schrijven: geen meta, geen pull; de
    // status volgt in `finally` (LST-0058).
    if (boundUser !== userId) return NOT_FLUSHED;
    cleared = Boolean(lists.cleared);
    if (cleared) return NOT_FLUSHED;
    const tasks =
      loadTaskQueue(userId, browserStorage).length > 0
        ? await flushOutbox(userId, supabase, browserStorage, {
            retryParked,
            queue: "tasks",
          })
        : EMPTY_TASK_FLUSH;
    if (boundUser !== userId) return NOT_FLUSHED;
    cleared = Boolean(tasks.cleared);
    if (cleared) return NOT_FLUSHED;

    queueLength.value = lists.queue.length + tasks.queue.length;
    lastError.value = lists.error ?? tasks.error ?? pullError;
    // Geparkeerde operaties over (#10): geen schone sync, het tijdstip en de
    // fout in de sync-meta (gezet door `flushOutbox`) blijven staan. Taken die
    // op de `tasks`-tabel wachten zijn geen fout, maar ook niet verstuurd: dan
    // ook geen nieuw tijdstip.
    const clean =
      lists.ok &&
      !lists.parkedCount &&
      tasks.ok &&
      !tasks.parkedCount &&
      !tasks.missingTable;
    if (clean) markSynced(userId);
    // refreshStatus() leidt de status af uit de outbox; de fout zit erin
    // gemarkeerd, dus bij niet-ok wordt dit "error".
    refreshStatus();

    if (!lists.ok || !tasks.ok) {
      // retry met backoff op basis van de hoogste attempt-teller. Alleen
      // geparkeerde operaties over (ok): geen retry-lus, die gaan pas bij de
      // volgende volledige sync opnieuw (#10). Taken die op de tabel wachten
      // zijn ook `ok`: geen retry-lus, de volgende flush probeert het weer.
      scheduleRetry(nextRetryAttempt([...lists.queue, ...tasks.queue]));
    }
    // Nog iets te versturen → geen pull van díe wachtrij: de lokale state
    // blijft leidend (§7.4). Alleen geparkeerde operaties (en wat erachter
    // wacht) over: wel pullen, rond hun sleutels (LST-0059).
    return {
      lists: lists.ok && pinnedKeys(lists.queue) !== null,
      tasks: tasks.ok && pinnedKeys(tasks.queue) !== null,
      clean,
    };
  } catch (err) {
    if (boundUser !== userId) return NOT_FLUSHED;
    // Onverwerkte fout (vangnet): status op error, leesbare tekst, retry.
    lastError.value = toUserFacingError(err);
    status.value = "error";
    const queue = loadAllQueues(userId);
    scheduleRetry(nextRetryAttempt(queue));
    return NOT_FLUSHED;
  } finally {
    flushing = false;
    // Gewiste opslag, zelfde gebruiker: de status opnieuw afleiden, anders
    // blijft hij op `syncing` staan (LST-0058).
    if (cleared && boundUser === userId) refreshStatus();
  }
}

/**
 * Een schone sync: nieuw tijdstip, ook in de sync-meta, zodat andere
 * tabbladen het via `storage` volgen. Best effort: een volle of geblokkeerde
 * opslag maakt een geslaagde sync niet alsnog tot een fout, start geen
 * retry-lus en laat `syncWithServer` nooit rejecten (§7.5).
 */
function markSynced(userId: string): void {
  lastSyncedAt.value = new Date().toISOString();
  try {
    saveSyncMeta(
      userId,
      { lastSyncedAt: lastSyncedAt.value, lastError: null },
      browserStorage,
    );
  } catch {
    // Alleen het tijdstip in andere tabbladen loopt dan achter.
  }
}

function scheduleRetry(attempts: number): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void runFlush(), backoffMs(attempts));
}

/**
 * Volledige sync: outbox pushen en daarna de server binnenhalen (alleen als
 * de outbox niets meer kan versturen; geparkeerde operaties houden hun eigen
 * sleutels lokaal, LST-0059). Eén tegelijk:
 * een tweede aanroep wacht op de lopende. De pill staat de hele tijd op
 * `syncing` en eindigt op `synced` of `error`. Reject nooit (§7.5).
 */
export function syncWithServer(): Promise<void> {
  if (!syncInFlight) {
    syncInFlight = doSync().finally(() => {
      syncInFlight = null;
    });
  }
  return syncInFlight;
}

async function doSync(): Promise<void> {
  const userId = boundUser;
  if (!userId || !supabase) return;
  lastFullSyncStartedAt = Date.now();
  pullError = null;

  // Een volledige sync probeert ook de geparkeerde operaties opnieuw (#10).
  const flushed = await runFlush(true);
  // Elke wachtrij laat alleen zijn eigen pull wachten (LST-0039).
  const due = (["lists", "tasks"] as const).flatMap((kind) => {
    if (!flushed[kind]) return [];
    const afterDiscard = discardedFrom.delete(kind);
    return pullers[kind].map((pull) => () => pull(afterDiscard));
  });
  if (due.length === 0 || boundUser !== userId) {
    refreshStatus();
    return;
  }

  pulling = true;
  status.value = "syncing";
  try {
    for (const pull of due) {
      try {
        pullError = (await pull()) ?? pullError;
      } catch (err) {
        pullError ??= toUserFacingError(err);
      }
    }
  } finally {
    pulling = false;
  }
  if (boundUser !== userId) return; // gebruiker gewisseld tijdens de pull

  // Een fout uit de flush (bv. van de andere wachtrij) blijft staan.
  lastError.value = pullError ?? lastError.value;
  if (!pullError && flushed.clean) markSynced(userId);
  refreshStatus();
}

/**
 * Gooit een geparkeerde operatie weg (LST-0070), met wat er bij hoort
 * (`discardEntry`), en haalt daarna met een volledige sync de versie van de
 * server binnen. Wat alleen hier bestond, verdwijnt meteen; de rest krijgt
 * offline pas bij de eerstvolgende sync de versie van de server. Reject niet door de sync (§7.5).
 */
async function discardParked(opId: string): Promise<void> {
  const userId = boundUser;
  if (!userId) return;
  const queues = [
    { kind: "lists", load: loadQueue, save: saveQueue },
    { kind: "tasks", load: loadTaskQueue, save: saveTaskQueue },
  ] as const;
  for (const { kind, load, save } of queues) {
    const before = load(userId, browserStorage);
    if (!before.some((entry) => entry.opId === opId)) continue;
    const after = discardEntry(before, opId);
    save(userId, after, browserStorage);
    discardedFrom.add(kind);
    const gone = discardedCreations(before, after);
    if (gone.size > 0) for (const drop of droppers[kind]) drop(gone);
  }
  queueLength.value = loadAllQueues(userId).length;
  refreshStatus();
  // De pull van een lopende sync laat de sleutels van vóór het weggooien nog
  // staan: wacht hem af en begin een nieuwe.
  if (syncInFlight) await syncInFlight;
  if (boundUser === userId) await syncWithServer();
}

export function useSync() {
  return {
    status,
    lastSyncedAt,
    lastError,
    queueLength,
    parked,
    parkedWithLater,
    discardParked,
    /**
     * Volledige sync, ook voor retry van gefaalde en geparkeerde operaties
     * (#10): de pill zolang er niets geparkeerd is, anders `Probeer opnieuw`
     * in het venster erachter (LST-0070).
     */
    syncNow: syncWithServer,
    markDirty,
  };
}
