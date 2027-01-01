import { ref, type Ref } from "vue";

import {
  discardedCreations,
  discardEntry,
  discardsLater,
  missingListOf,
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
  PULL_DROPPED,
  hasFailed,
  isParked,
  type OutboxEntry,
  type PullResult,
  type QueueKind,
} from "../types/sync";

export type SyncStatus = "synced" | "pending" | "syncing" | "error";

/**
 * Haalt de server binnen in de lokale state. Geeft een leesbare NL-fout terug,
 * `null` bij succes (of als er niets te halen viel), of `PULL_DROPPED` als het
 * antwoord is weggegooid (LST-0080). Wordt door `useLists`
 * geregistreerd; zo kent deze module de lijst-data niet (geen circulaire import).
 * `afterDiscard`: er is een geparkeerde operatie weggegooid (LST-0070); ook wat
 * normaal buiten de pull valt (`olderDays`) moet terug naar de server.
 */
type Puller = (afterDiscard: boolean) => Promise<PullResult>;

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
 * `overtaken`: wachtrijen die goed verstuurd zijn, maar waar tijdens het
 * versturen alweer iets bij kwam. Hun pull kan niet doorgaan (LST-0080).
 * `unsent`: wachtrijen waarvan het versturen mislukte of offline niet kon; hun
 * pull komt na de retry of `online` (LST-0105).
 */
interface FlushOutcome {
  lists: boolean;
  tasks: boolean;
  clean: boolean;
  overtaken: QueueKind[];
  unsent: QueueKind[];
}

const NOT_FLUSHED: FlushOutcome = {
  lists: false,
  tasks: false,
  clean: false,
  overtaken: [],
  unsent: [],
};

/** Offline of een onverwachte fout: beide wachtrijen moeten nog. */
const SEND_FAILED: FlushOutcome = {
  ...NOT_FLUSHED,
  unsent: ["lists", "tasks"],
};

/**
 * Sync-status + scheduler (singleton-state).
 *
 * Statussen (zie AGENTS.md §7.4):
 * - `synced`:   outbox leeg, geen fouten — alles gesynchroniseerd.
 * - `pending`:  outbox heeft openstaande (niet gefaalde) operaties.
 * - `syncing`:  een verzending of volledige sync loopt nu (niet de stille
 *               inhaalpull).
 * - `error`:    een operatie of de pull is mislukt (de outbox wordt met
 *               backoff herhaald; de pull bij de volgende sync of verzending),
 *               of er staan geparkeerde operaties in de outbox (#10).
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
 *
 * Gooit een pull zijn antwoord weg (lokale wijziging tijdens de pull), mislukt
 * hij, of gaat hij niet door omdat het versturen mislukte, dan is er niets
 * binnengekomen: geen nieuw tijdstip, en de pull blijft **open** (`owedPulls`).
 * Hij gaat stil mee met de volgende verzending (`catchUp`, LST-0080/0104/0105).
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
/** Telt elke echte wissel van account, ook uitloggen (LST-0103). */
let signIns = 0;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
/** Tijdstip van de eerste wijziging die nog op verzending wacht. */
let firstPendingAt: number | null = null;
/** Start van de laatste volledige sync (voor de pull-begrenzing). */
let lastFullSyncStartedAt: number | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** Er wordt nu verstuurd. Net als alles wat loopt van déze keer inloggen: een
 *  ander account ziet er niets van en begint zelf (LST-0103, LST-0121). */
let flushing = false;
/** Er loopt een volledige sync, van begin tot eind (LST-0121). */
let syncing = false;
/** Het versturen liep vast op een onverwachte fout: rood tot de volgende poging (LST-0123). */
let flushCrashed = false;
/** Fout van een mislukte pull; houdt de pill rood tot alles binnen is. */
let pullError: string | null = null;
let flushInFlight: Promise<FlushOutcome> | null = null;
/** Probeert de lopende flush ook de geparkeerde operaties opnieuw (#10)? */
let flushInFlightRetriesParked = false;
/** Per account de lopende run van dit tabblad, ook van een vorige keer inloggen. */
const running = new Map<string, Promise<unknown>>();
let syncInFlight: Promise<void> | null = null;
/** Wachtrijen waarvan een pull nog moet: weggegooid, mislukt of niet gestart. */
const owedPulls = new Set<QueueKind>();
/** De fout per wachtrij die sinds een mislukte pull niet meer binnenkwam. */
const failedPulls = new Map<QueueKind, string>();
/** De lopende stille inhaalpull; een volledige sync wacht erop. */
let catchUpInFlight: Promise<void> | null = null;
/** Verstuurd terwijl de inhaalpull liep: die ronde komt er meteen achteraan. */
let flushedMeanwhile: FlushOutcome | null = null;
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
/** Hoe vaak de verbinding wegviel; zo herkent een inhaalpull dat (LST-0080). */
let connectionDrops = 0;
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
    connectionDrops += 1;
    status.value = "error";
    lastError.value = NETWORK_ERROR;
  });
  window.addEventListener("online", () => {
    offlineMode = false;
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    // Loopt er nog iets, dan meteen weer de spinner (LST-0121).
    if (isRunning()) refreshStatus();
    if (boundUser) void flushAndCatchUp();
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

/**
 * Onthoudt deze keer inloggen. De functie geeft `false` zodra er uitgelogd of
 * gewisseld is, ook als hetzelfde account daarna terugkomt: wat dan nog loopt,
 * hoort bij niemand meer en raakt niets aan (LST-0103).
 */
function currentSignIn(): () => boolean {
  const mine = signIns;
  return () => signIns === mine;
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
  if (userId !== boundUser) {
    // Wat nog loopt is van het vorige account; het nieuwe wacht er niet op.
    signIns += 1;
    flushInFlight = null;
    flushInFlightRetriesParked = false;
    syncInFlight = null;
    flushing = false;
    syncing = false;
  }
  boundUser = userId;
  // Leg 'offline' ook bij koud starten vast (het offline-event was dan al voorbij).
  offlineMode = typeof navigator !== "undefined" && navigator.onLine === false;
  cancelScheduledFlush();
  owedPulls.clear();
  failedPulls.clear();
  catchUpInFlight = null;
  flushedMeanwhile = null;
  lastFullSyncStartedAt = null;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  status.value = "synced";
  lastError.value = null;
  pullError = null;
  flushCrashed = false;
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

/** Loopt er voor deze gebruiker een verzending of een volledige sync? */
function isRunning(): boolean {
  return flushing || syncing;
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
  // De spinner gaat voor rood: een wijziging tijdens een retry verbergt niet
  // dat er nog iets loopt. De stille inhaalpull telt niet mee (LST-0121).
  if (isRunning()) status.value = "syncing";
  else if (queue.some(hasFailed) || pullError || flushCrashed)
    status.value = "error";
  else status.value = queue.length > 0 ? "pending" : "synced";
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
  startSyncTimer(Math.max(0, Math.min(FLUSH_DEBOUNCE_MS, untilMaxWait)));
}

function startSyncTimer(delay: number): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    // Alleen voor een open pull gezet, en die is intussen al ingehaald.
    if (firstPendingAt === null && owedPulls.size === 0) return;
    const ready = boundUser ? readyWithoutFlush(boundUser) : null;
    if (ready) {
      // Alleen een open pull: geen flush, die zou de pill even op `syncing`
      // zetten. Offline blijft hij open tot `online`.
      cancelScheduledFlush();
      if (navigator.onLine !== false) catchUp(ready);
      return;
    }
    void flushAndCatchUp();
  }, delay);
}

/**
 * Kan de open pull zonder eerst te versturen (LST-0080)? Dan is er geen eigen
 * wijziging gepland en heeft de open wachtrij niets meer te versturen (leeg, of
 * alleen geparkeerd). `null`: gewoon versturen.
 */
function readyWithoutFlush(userId: string): FlushOutcome | null {
  if (owedPulls.size === 0) return null;
  const lists = loadQueue(userId, browserStorage);
  const tasks = loadTaskQueue(userId, browserStorage);
  const clean = lists.length + tasks.length === 0;
  if (firstPendingAt !== null && !clean) return null;
  const ready: FlushOutcome = {
    lists: pinnedKeys(lists) !== null,
    tasks: pinnedKeys(tasks) !== null,
    clean,
    overtaken: [],
    unsent: [],
  };
  return [...owedPulls].every((kind) => ready[kind]) ? ready : null;
}

/** Een geplande verzending vervalt (er wordt nu meteen verstuurd). */
function cancelScheduledFlush(): void {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
  firstPendingAt = null;
}

/**
 * Nu meteen versturen, zonder de wachttijd af te wachten (app naar de
 * achtergrond). Alleen pushen, op een nog open pull na (`catchUp`).
 */
export function flushNow(): Promise<boolean> {
  return flushAndCatchUp().then((outcome) => outcome.lists && outcome.tasks);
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
  const isCurrent = currentSignIn();
  // Laatste kans: ook de geparkeerde operaties nog één keer (#10). Blijven ze
  // geparkeerd, dan tellen ze als niet-verstuurde wijzigingen.
  await runFlush(true);
  // Gaat het uitloggen niet door, dan komt een open pull alsnog (LST-0080).
  if (isCurrent()) planOpenPull();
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
  const isCurrent = currentSignIn();
  if (flushInFlight) {
    if (!retryParked || flushInFlightRetriesParked) return flushInFlight;
    return flushInFlight.then(() =>
      isCurrent() ? runFlush(true) : NOT_FLUSHED,
    );
  }
  flushInFlightRetriesParked = retryParked;
  flushInFlight = lockedFlush(retryParked).finally(() => {
    if (!isCurrent()) return;
    flushInFlight = null;
    flushInFlightRetriesParked = false;
  });
  return flushInFlight;
}

function lockedFlush(retryParked: boolean): Promise<FlushOutcome> {
  const userId = boundUser;
  if (!userId || !supabase) return Promise.resolve(NOT_FLUSHED);
  const isCurrent = currentSignIn();
  const run = () =>
    withFlushLock(userId, () =>
      // Gebruiker gewisseld terwijl we op het slot wachtten: niets versturen.
      isCurrent() ? doFlush(retryParked) : Promise.resolve(NOT_FLUSHED),
    );
  // Na A, B en terug naar A loopt de oude run van A misschien nog. De lease
  // laat hetzelfde tabblad door, dus hier wachten: anders voegt de nieuwe run
  // een wijziging in een create die al onderweg is (LST-0128).
  const before = running.get(userId);
  const mine = (before ? before.then(run, run) : run()).finally(() => {
    if (running.get(userId) === mine) running.delete(userId);
  });
  running.set(userId, mine);
  return mine;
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
    return SEND_FAILED;
  }
  const userId = boundUser;
  const isCurrent = currentSignIn();
  flushing = true;
  flushCrashed = false;
  refreshStatus();

  // `flushOutbox` mag nooit rejecten, maar dit is het vangnet (D3): mocht er
  // tóch een onverwerkte fout doorheen komen, dan krijgen we een leesbare
  // NL-fout + error-status, en `flushing` komt in `finally` altijd vrij — de
  // status blijft nooit hangen op `syncing`.
  try {
    const parkedBefore = new Set(
      loadAllQueues(userId).flatMap((e) => (isParked(e) ? [e.opId] : [])),
    );
    // Eerst de lijsten, dan de taken (LST-0039), allebei binnen dit slot. Een
    // fout in de ene wachtrij houdt de andere niet op.
    const lists = await flushOutbox(userId, supabase, browserStorage, {
      retryParked,
      isCurrent,
    });
    // Uitgelogd of gewisseld tijdens het versturen: dit resultaat hoort bij
    // een andere gebruiker. Niets aan de status, meta of retry van de nieuwe
    // gebruiker veranderen. Heeft een ander tabblad de opslag gewist, dan ook
    // niets meer voor deze gebruiker schrijven: geen meta, geen pull; de
    // status volgt in `finally` (LST-0058).
    if (!isCurrent()) return NOT_FLUSHED;
    if (lists.cleared) return NOT_FLUSHED;
    const tasks =
      loadTaskQueue(userId, browserStorage).length > 0
        ? await flushOutbox(userId, supabase, browserStorage, {
            retryParked,
            isCurrent,
            queue: "tasks",
          })
        : EMPTY_TASK_FLUSH;
    if (!isCurrent()) return NOT_FLUSHED;
    if (tasks.cleared) return NOT_FLUSHED;

    queueLength.value = lists.queue.length + tasks.queue.length;
    lastError.value = lists.error ?? tasks.error ?? pullError;
    // Geparkeerde operaties over (#10): geen schone sync, het tijdstip en de
    // fout (gezet door `flushOutbox`) in de sync-meta blijven staan. Taken die
    // op de `tasks`-tabel wachten zijn geen fout, maar ook niet verstuurd: dan
    // ook geen nieuw tijdstip.
    const clean =
      lists.ok &&
      !lists.parkedCount &&
      tasks.ok &&
      !tasks.parkedCount &&
      !tasks.missingTable;
    // Bij een volledige sync beslist `doSync` na de pulls over het tijdstip;
    // staat er nog een pull open, dan blijft het oude staan (LST-0080).
    if (!syncInFlight) recordSync(userId, clean);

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
    const listsDone = pinnedKeys(lists.queue) !== null;
    const tasksDone = pinnedKeys(tasks.queue) !== null;
    // Nu geparkeerd, misschien omdat zijn lijst elders verwijderd is: alleen
    // een pull weet dat, en brengt hem dan terug (`reviveLists`, LST-0114).
    const lostList = (entry: OutboxEntry): boolean =>
      isParked(entry) &&
      !parkedBefore.has(entry.opId) &&
      missingListOf(entry) !== null;
    if (lists.queue.some(lostList)) owedPulls.add("lists");
    if (tasks.queue.some(lostList)) owedPulls.add("tasks");
    const overtaken: QueueKind[] = [];
    if (lists.ok && !listsDone) overtaken.push("lists");
    if (tasks.ok && !tasksDone && !tasks.missingTable) overtaken.push("tasks");
    const unsent: QueueKind[] = [];
    if (!lists.ok) unsent.push("lists");
    if (!tasks.ok) unsent.push("tasks");
    return {
      lists: lists.ok && listsDone,
      tasks: tasks.ok && tasksDone,
      clean,
      overtaken,
      unsent,
    };
  } catch (err) {
    if (!isCurrent()) return NOT_FLUSHED;
    // Onverwerkte fout (vangnet): status op error, leesbare tekst, retry.
    // Alleen het soort fout in de console: in de melding kan inhoud van de
    // gebruiker staan (LST-0126).
    if (import.meta.env.DEV) {
      console.warn(
        "useSync: onverwachte fout bij het versturen",
        err instanceof Error ? err.name : typeof err,
      );
    }
    lastError.value = toUserFacingError(err);
    flushCrashed = true;
    const queue = loadAllQueues(userId);
    scheduleRetry(nextRetryAttempt(queue));
    return SEND_FAILED;
  } finally {
    // Pas nu de status afleiden, voor elke uitgang: eerder telt deze
    // verzending nog als lopend en blijft de spinner staan (LST-0121).
    if (isCurrent()) {
      flushing = false;
      refreshStatus();
    }
  }
}

/**
 * Een schone sync: nieuw tijdstip, ook in de sync-meta, zodat andere
 * tabbladen het via `storage` volgen. De enige plek die dat tijdstip schrijft
 * (LST-0120). Best effort: een volle of geblokkeerde opslag maakt een
 * geslaagde sync niet alsnog tot een fout, start geen retry-lus en laat
 * `syncWithServer` nooit rejecten (§7.5).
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

/** Een nieuw tijdstip alleen na een schone sync zonder open pull (LST-0080). */
function recordSync(userId: string, clean: boolean): void {
  if (clean && owedPulls.size === 0) markSynced(userId);
}

function scheduleRetry(attempts: number): void {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void flushAndCatchUp();
  }, backoffMs(attempts));
}

/**
 * Haalt de pulls binnen van elke wachtrij die dat na de flush toelaat (elke
 * wachtrij laat alleen zijn eigen pull wachten, LST-0039) en houdt bij welke
 * open blijven: weggegooid of mislukt (LST-0104). Valt bij een inhaalpull
 * (`quiet`) de verbinding weg, dan blijft hij open zonder fout. Reject nooit.
 */
async function runPulls(
  flushed: FlushOutcome,
  quiet = false,
): Promise<{ error: string | null; dropped: boolean }> {
  const isCurrent = currentSignIn();
  const drops = connectionDrops;
  let error: string | null = null;
  let anyDropped = false;
  for (const kind of ["lists", "tasks"] as const) {
    if (!flushed[kind]) continue;
    let dropped = false;
    let failed: string | null = null;
    const afterDiscard = discardedFrom.delete(kind);
    for (const pull of pullers[kind]) {
      try {
        const result = await pull(afterDiscard);
        if (result === PULL_DROPPED) dropped = true;
        else if (result !== null) failed = result;
      } catch (err) {
        failed ??= toUserFacingError(err);
      }
      // Gebruiker gewisseld: niets bijhouden voor de nieuwe.
      if (!isCurrent()) return { error: null, dropped: false };
    }
    if (failed !== null) {
      const lost = connectionDrops !== drops || offlineMode;
      if (!quiet || !lost) failedPulls.set(kind, failed);
    } else if (!dropped) failedPulls.delete(kind);
    error = failed ?? error;
    if (dropped || failed !== null) owedPulls.add(kind);
    else owedPulls.delete(kind);
    anyDropped ||= dropped;
  }
  return { error, dropped: anyDropped };
}

/** Versturen, en daarna een nog open pull inhalen (LST-0080). */
function flushAndCatchUp(): Promise<FlushOutcome> {
  const isCurrent = currentSignIn();
  return runFlush().then((flushed) => {
    if (isCurrent()) catchUp(flushed);
    return flushed;
  });
}

/**
 * De sessie is ververst (LST-0132): haal in wat intussen niet lukte. Zonder
 * open pull gebeurt er niets, dus een gewone verversing merkt niemand.
 */
export async function resumeSync(): Promise<void> {
  const isCurrent = currentSignIn();
  await syncInFlight;
  if (isCurrent() && owedPulls.size > 0) await flushAndCatchUp();
}

/**
 * De stille inhaalpull (LST-0080): haalt binnen wat een weggegooide pull liet
 * liggen. Geen `syncing`: de gebruiker vroeg er niet om. Hooguit één keer per
 * verzending of timer, dus nooit een eigen lus. Mislukte het versturen, dan
 * blijft de pull open tot de bestaande retry (of `online`) slaagt.
 */
function catchUp(flushed: FlushOutcome): void {
  const userId = boundUser;
  if (!userId || syncInFlight) return;
  if (catchUpInFlight) {
    flushedMeanwhile = flushed;
    return;
  }
  if (!canCatchUp(flushed)) return;
  const run = doCatchUp(userId, flushed).finally(() => {
    if (catchUpInFlight !== run) return;
    catchUpInFlight = null;
    const next = flushedMeanwhile;
    flushedMeanwhile = null;
    if (next) catchUp(next);
  });
  catchUpInFlight = run;
}

/** Staat er een pull open die na deze verzending door kan? */
function canCatchUp(flushed: FlushOutcome | null): boolean {
  return flushed !== null && [...owedPulls].some((kind) => flushed[kind]);
}

async function doCatchUp(userId: string, flushed: FlushOutcome): Promise<void> {
  const isCurrent = currentSignIn();
  const drops = connectionDrops;
  const { error, dropped } = await runPulls(flushed, true);
  // Gewisseld, of er wacht een volledige sync: die doet alles opnieuw.
  if (!isCurrent() || syncInFlight) return;
  // Intussen verstuurd: die ronde haalt meteen op wat nog open staat.
  if (canCatchUp(flushedMeanwhile)) return;
  if (error) {
    // Viel de verbinding weg, dan is dat geen fout van de pull (ook niet als
    // ze alweer terug is): `online` haalt hem alsnog binnen.
    if (connectionDrops === drops && !offlineMode) {
      pullError = error;
      lastError.value = error;
    }
  } else if (!dropped && failedPulls.size === 0) {
    // Alles binnen: ook een eerdere pull-fout is hiermee voorbij.
    if (lastError.value === pullError) lastError.value = null;
    pullError = null;
    const { lists, tasks, clean } = flushedMeanwhile ?? flushed;
    if (lists && tasks) recordSync(userId, clean);
  }
  refreshStatus();
  if (dropped) planCatchUp();
}

/**
 * De wijziging die de pull weggooide plant meestal zelf al een verzending. Zo
 * niet (al verstuurd, of uit een ander tabblad), dan dezelfde wachttijd. Telt
 * niet als wachtende wijziging: `firstPendingAt` en de pill blijven zoals ze zijn.
 */
function planCatchUp(): void {
  if (!syncTimer) startSyncTimer(FLUSH_DEBOUNCE_MS);
}

/**
 * Staat er nog een pull open terwijl er geen retry meer loopt die hem inhaalt?
 * Dan alsnog plannen. Na een echte pull-fout niet: die wacht op de volgende
 * verzending of sync.
 */
function planOpenPull(): void {
  if (owedPulls.size > 0 && !retryTimer && !pullError) planCatchUp();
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
    const isCurrent = currentSignIn();
    syncInFlight = doSync().finally(() => {
      if (!isCurrent()) return;
      syncInFlight = null;
      // De enige plek waar de spinner van een volledige sync stopt (LST-0121).
      if (!syncing) return;
      syncing = false;
      refreshStatus();
    });
  }
  return syncInFlight;
}

async function doSync(): Promise<void> {
  const userId = boundUser;
  if (!userId || !supabase) return;
  lastFullSyncStartedAt = Date.now();
  pullError = null;
  // Meteen de spinner, ook bij het wachten op de inhaalpull of het slot.
  const isCurrent = currentSignIn();
  syncing = true;
  refreshStatus();
  if (catchUpInFlight) {
    await catchUpInFlight;
    if (!isCurrent()) return;
  }

  // Een volledige sync probeert ook de geparkeerde operaties opnieuw (#10).
  const flushed = await runFlush(true);
  if (!isCurrent()) return;

  // Al tijdens het versturen ingehaald door een wijziging: die pull gaat nu
  // niet door en blijft dus ook open (LST-0080).
  for (const kind of flushed.overtaken) owedPulls.add(kind);
  // Versturen mislukt: de retry of `online` haalt deze pull in (LST-0105).
  for (const kind of flushed.unsent) owedPulls.add(kind);
  let dropped = flushed.overtaken.length > 0;
  if (flushed.lists || flushed.tasks) {
    const pulled = await runPulls(flushed);
    if (!isCurrent()) return; // gebruiker gewisseld tijdens de pull
    pullError = pulled.error;
    dropped ||= pulled.dropped;
  }

  // Een fout uit de flush (bv. van de andere wachtrij) blijft staan.
  lastError.value = pullError ?? lastError.value;
  // Wacht een pull op de ontbrekende `tasks`-tabel (deploy-gat) of is de opslag
  // gewist, dan komt hij voorlopig niet: niet rood laten en niets voor plannen.
  const comes = (kind: QueueKind) =>
    flushed[kind] ||
    flushed.overtaken.includes(kind) ||
    flushed.unsent.includes(kind);
  for (const kind of failedPulls.keys()) {
    if (!comes(kind)) failedPulls.delete(kind);
  }
  // Mislukte een pull al eerder en kwam hij nu ook niet binnen: nog steeds rood.
  pullError ??= [...failedPulls.values()][0] ?? null;
  lastError.value ??= pullError;
  recordSync(userId, flushed.clean);
  if (dropped) planCatchUp();
  else if ([...owedPulls].some(comes)) planOpenPull();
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
  const isCurrent = currentSignIn();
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
  if (isCurrent()) await syncWithServer();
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
