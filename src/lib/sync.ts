import type { SupabaseClient } from "@supabase/supabase-js";

import { toUserFacingError } from "./errorMessages";
import {
  PARK_AFTER_ATTEMPTS,
  UNKNOWN_OPERATION_CODE,
  blockKeys,
  compactOutbox,
  isPermanentError,
  nextBatch,
  readyEntries,
  wasRefused,
  withoutSent,
} from "./outbox";
import {
  NOT_SENT,
  SENDING,
  isParked,
  mayHaveArrived,
  type OutboxEntry,
  type QueueKind,
} from "../types/sync";
import type { List, Task, TodoList } from "../types/app";
import type { Database, TasksRow, TodoListsRow } from "./database.types";
import { addDays } from "./localDate";
import { isInCopy, keepInCopy } from "./sentCopy";
import { TASK_WINDOW_DAYS } from "./taskWindow";
import {
  loadQueue,
  saveQueue,
  loadSyncMeta,
  saveSyncMeta,
  loadTaskQueue,
  saveTaskQueue,
  loadTaskSyncMeta,
  saveTaskSyncMeta,
  storageWasFull,
  queueKey,
  taskQueueKey,
  type StorageBackend,
  type SyncMeta,
} from "./storage";

/** Waar een wachtrij en zijn sync-meta staan (§7.1). */
interface QueueStore {
  /** De key van de wachtrij (bestaat hij nog, of is hij gewist?). */
  key(userId: string): string;
  load(userId: string, backend: StorageBackend): OutboxEntry[];
  save(userId: string, queue: OutboxEntry[], backend: StorageBackend): void;
  loadMeta(userId: string, backend: StorageBackend): SyncMeta;
  saveMeta(userId: string, meta: SyncMeta, backend: StorageBackend): void;
}

const QUEUE_STORES: Record<QueueKind, QueueStore> = {
  lists: {
    key: queueKey,
    load: loadQueue,
    save: saveQueue,
    loadMeta: loadSyncMeta,
    saveMeta: saveSyncMeta,
  },
  tasks: {
    key: taskQueueKey,
    load: loadTaskQueue,
    save: saveTaskQueue,
    loadMeta: loadTaskSyncMeta,
    saveMeta: saveTaskSyncMeta,
  },
};

/**
 * Verwerkt de outbox van één gebruiker in FIFO-volgorde met per-entiteit
 * operaties (create/update/delete per lijst/item).
 *
 * Dit vervangt de oude "bulk-wipe" (`DELETE .eq(owner_id, ...)` gevolgd door
 * mass-insert van de volledige snapshot), die de oorzaak was van het
 * cross-user datalek. Er wordt NOOIT in bulk over de huidige snapshot
 * geschreven; alleen expliciet in de outbox geplaatste operaties raken de
 * server.
 *
 * Bij de eerste fout wordt gestopt en de betreffende operatie gemarkeerd
 * (`attempts+1`, `lastError`) zodat de UI dit kan tonen en met backoff
 * opnieuw kan proberen. FIFO-volgorde en de volgordeafhankelijkheid tussen
 * operaties (bv. item.create ná list.create van dezelfde lijst) blijven zo
 * gegarandeerd.
 */
export interface FlushResult {
  /**
   * `true` = niets houdt de wachtrij op: alles wat mocht is verstuurd.
   * Geparkeerde operaties (#10) en wat erachter wacht kunnen er nog staan.
   */
  ok: boolean;
  /** Foutmelding als een operatie faalde. */
  error: string | null;
  /** Aantal succesvol verwerkte operaties in deze run. */
  syncedCount: number;
  queuedCount: number;
  /** Aantal geparkeerde operaties in de wachtrij na de run (#10). */
  parkedCount: number;
  /**
   * De `tasks`-tabel bestaat (nog) niet op de server (LST-0039): de run stopte
   * bij de eerste taakoperatie zonder iets te markeren. Een deploy-gat, geen
   * weigering: de operaties blijven ongemoeid staan, en geen retry-lus.
   */
  missingTable: boolean;
  /** Outbox na de run (voor statusopbouw). */
  queue: OutboxEntry[];
  /**
   * De opslag van de gebruiker is tijdens de run gewist (uitloggen, ook in
   * een ander tabblad): niets opgeslagen, en de aanroeper schrijft ook niets
   * meer voor deze gebruiker (LST-0058).
   */
  cleared?: boolean;
}

interface FlushOptions {
  /**
   * Ook de geparkeerde operaties opnieuw proberen (#10), elk één keer. Bij
   * een volledige sync (`Probeer opnieuw` in het venster, de swipe, terugkeren
   * naar de app) en vóór het uitloggen; niet bij de automatische flush/backoff.
   */
  retryParked?: boolean;
  /**
   * Welke wachtrij (LST-0039): `lists` (standaard, `lijstjes:queue:<userId>`)
   * of `tasks` (`lijstjes:task-queue:<userId>`). Dezelfde engine; alleen de
   * opslag verschilt, en bij taken telt een ontbrekende tabel als deploy-gat.
   */
  queue?: QueueKind;
  /**
   * Is dit nog dezelfde keer inloggen (LST-0128)? Zo niet, dan stopt de run
   * zonder fout: een request zou met de sessie van een ander vertrekken, of
   * zonder. Wat niet zeker aankwam blijft in de wachtrij.
   */
  isCurrent?: () => boolean;
}

const ALWAYS = (): boolean => true;

/** Wat een mislukte poging aan een operatie verandert. */
type FailureState = Pick<
  OutboxEntry,
  | "attempts"
  | "rejections"
  | "refusedOnly"
  | "lastError"
  | "lastCode"
  | "parkedAt"
>;

/**
 * Was deze operatie vóór dit request zeker niet aangekomen: nieuw, of alleen
 * geweigerd (ook in een bundel: daar komt dan niets van aan)?
 */
function neverArrived(entry: OutboxEntry): boolean {
  if (!mayHaveArrived(entry)) return true;
  return entry.refusedOnly === true && entry.lastError !== SENDING.lastError;
}

/**
 * De stand na een mislukte poging als de volledige niet past (LST-0119): nooit
 * langer dan wat er al staat, dus dit past altijd. De poging telt (van 9 naar
 * 10 niet: de backoff is dan al maximaal) en `rejections` gaat alleen terug.
 * Tekst en code blijven zoals ze waren. Het merkteken `SENDING` past altijd,
 * het weghalen (`NOT_SENT`) niet: dan blijft het staan, de veilige kant.
 */
function shortState(
  stored: OutboxEntry,
  next: Partial<FailureState> = {},
): OutboxEntry {
  const { attempts, rejections = 0 } = next;
  if (attempts === undefined)
    return next.lastError === "" ? { ...stored, ...SENDING } : stored;
  const longer = String(attempts).length > String(stored.attempts).length;
  const short: OutboxEntry = {
    ...stored,
    attempts: longer ? stored.attempts : attempts,
    lastError: stored.lastError ?? "",
  };
  if (stored.rejections !== undefined)
    short.rejections = Math.min(stored.rejections, rejections);
  return short;
}

export async function flushOutbox(
  userId: string,
  client: SupabaseClient<Database>,
  backend: StorageBackend,
  options: FlushOptions = {},
): Promise<FlushResult> {
  const kind: QueueKind = options.queue ?? "lists";
  const isCurrent = options.isCurrent ?? ALWAYS;
  const store = QUEUE_STORES[kind];
  const stored = store.load(userId, backend);
  // Wachtende operaties eerst samenvoegen (§7.3): minder requests. De
  // samengevoegde wachtrij wordt meteen opgeslagen, zodat een afgebroken run
  // niet opnieuw met de oude, langere wachtrij begint.
  const queue = compactOutbox(stored);
  if (queue.length !== stored.length) {
    store.save(userId, queue, backend);
    // Gemaakt en weer verwijderd valt hier weg zonder versturen (LST-0096). Wat
    // nog wacht, blijft uit de kopie: dat zou plek kosten die de wachtrij
    // tijdens het versturen nodig heeft.
    const kept = new Set(queue.map((entry) => entry.opId));
    const leaving = stored.filter((entry) => !kept.has(entry.opId));
    keepInCopy(
      userId,
      kind,
      { before: leaving, leaving, after: queue },
      backend,
    );
  }
  if (queue.length === 0) {
    return {
      ok: true,
      error: null,
      syncedCount: 0,
      queuedCount: 0,
      parkedCount: 0,
      missingTable: false,
      queue,
    };
  }

  /**
   * Sleutels (item, lijst, volgorde) van geparkeerde operaties: wat daarvan
   * afhangt wacht erachter en gaat nooit blind de deur uit (#10).
   */
  const blocked = new Set<string>();
  const block = (entry: OutboxEntry): void => {
    for (const key of blockKeys(entry)) blocked.add(key);
  };
  const pending: OutboxEntry[] = [];
  for (const entry of queue) {
    if (isParked(entry) && !options.retryParked) block(entry);
    else pending.push(entry);
  }

  const done: OutboxEntry[] = [];
  /** De nieuwe stand van operaties: onderweg, gefaald of geparkeerd. */
  const updated = new Map<string, Partial<FailureState>>();
  /** Zoveel van `done` is al uit de opgeslagen wachtrij. */
  let takenOut = 0;
  let syncedCount = 0;

  /**
   * De wachtrij tot nu toe, opgebouwd vanuit de wachtrij zoals die **nu** is:
   * verstuurde operaties eruit, de gefaalde bijgewerkt. Wat tijdens het
   * versturen is toegevoegd (of weggehaald, bv. door een verwijderde lijst)
   * blijft zo staan, ook binnen een operatie: van een gefaalde verandert alleen
   * de stand, niet de inhoud (LST-0097). De uitzondering is een ingehaalde plek
   * in een wachtende `task.reorder` (`withoutSent`, LST-0131). Verstuurde
   * operaties komen nooit terug in de wachtrij, anders worden ze bij de retry
   * dubbel verstuurd.
   *
   * `leaving` = wat er nu verstuurd uit gaat. Een verstuurde operatie die al
   * uit de wachtrij gehaald was, telt niet mee: de gebruiker wilde haar niet.
   */
  const currentQueue = (
    stored = store.load(userId, backend),
    withState: typeof shortState = (entry, next) => ({ ...entry, ...next }),
  ): {
    before: OutboxEntry[];
    leaving: OutboxEntry[];
    after: OutboxEntry[];
  } => {
    const doneIds = new Set(done.map((entry) => entry.opId));
    const before = stored.map((entry) =>
      withState(entry, updated.get(entry.opId)),
    );
    const leaving = before.filter((entry) => doneIds.has(entry.opId));
    const after = withoutSent(before, doneIds);
    return { before, leaving, after };
  };

  /**
   * Haalt het verstuurde uit de wachtrij en zet het in de kopie: daarna staat
   * het nergens anders meer (LST-0096). Past de volledige stand van wat mislukt
   * is niet, of is er daardoor geen plek meer voor de kopie, dan de korte
   * (LST-0119): een verstuurde wijziging gaat vóór de reden van een fout. Zonder
   * haar in de kopie schrijft de volgende wijziging de oude waarde eroverheen
   * (LST-0122).
   */
  const takeOutSent = (): ReturnType<typeof currentQueue> => {
    const stored = store.load(userId, backend);
    const full = currentQueue(stored);
    const inCopy =
      !storageWasFull(() => store.save(userId, full.after, backend)) &&
      keepInCopy(userId, kind, full, backend);
    if (inCopy) return full;
    const short = currentQueue(stored, shortState);
    store.save(userId, short.after, backend);
    keepInCopy(userId, kind, short, backend);
    return short;
  };

  /**
   * De run begon met een niet-lege wachtrij. Is zijn key nu weg, dan is de
   * opslag van deze gebruiker tijdens het versturen gewist (uitloggen, een
   * ander tabblad).
   */
  const isCleared = (): boolean => backend.getItem(store.key(userId)) === null;

  /**
   * Zet vlak vóór een request in de opslag wat de app moet weten als hij
   * tijdens dat request dichtgaat (LST-0109): wat al verstuurd is, is weg uit
   * de wachtrij, en wat van dit request het merkteken nodig heeft, is `SENDING`
   * (`needsMarker`). Eén keer schrijven, en alleen als er iets verandert.
   *
   * Loopt de kopie achter (volle opslag), dan blijft het verstuurde tot het
   * eind staan (met het merkteken): de kopie bijwerken zou de ruimte
   * innemen die `finish` nodig heeft om te bewaren wat er mislukt is. Past de
   * wachtrij niet, dan de korte stand (LST-0119), zodat het merkteken er staat;
   * past ook die niet, dan blijft de vorige staan en gaat het versturen door.
   *
   * Geeft `false` als de opslag gewist is: dan gaat er niets meer weg.
   */
  const prepare = (batch: readonly OutboxEntry[]): boolean => {
    if (isCleared()) return false;
    const marked = batch.filter(
      (entry) =>
        needsMarker(entry) &&
        entry.lastError !== SENDING.lastError &&
        (!mayHaveArrived(entry) || wasRefused(entry) || entry.refusedOnly),
    );
    for (const entry of marked) updated.set(entry.opId, SENDING);
    if (marked.length === 0 && takenOut === done.length) return true;
    const stored = store.load(userId, backend);
    const full = currentQueue(stored);
    const { leaving, after } = full;
    const inCopy = isInCopy(
      userId,
      kind,
      { before: leaving, leaving, after },
      backend,
    );
    if (marked.length === 0 && !inCopy) return true;
    const save = (queues: typeof full): void => {
      store.save(userId, inCopy ? queues.after : queues.before, backend);
      if (inCopy) takenOut = done.length;
    };
    if (storageWasFull(() => save(full)))
      storageWasFull(() => save(currentQueue(stored, shortState)));
    return true;
  };

  /**
   * De server heeft dit hele request geweigerd: wat deze run als `SENDING`
   * zette, is niet aangekomen. Stond het er al van een vorige run,
   * dan blijft het staan: over dat request is niets bekend.
   */
  const notArrived = (batch: readonly OutboxEntry[]): void => {
    for (const entry of batch) {
      if (updated.get(entry.opId) === SENDING)
        updated.set(entry.opId, NOT_SENT);
    }
  };

  /**
   * Markeert `failed` (`attempts+1`, `lastError`, `lastCode`). Een operatie
   * die **alleen** verstuurd werd en blijvend geweigerd is, telt een
   * weigering (`rejections`); een tijdelijke fout zet die telling terug. Bij
   * `PARK_AFTER_ATTEMPTS` weigeringen op rij wordt hij geparkeerd. Een al
   * geparkeerde blijft geparkeerd; faalt hij alleen door de verbinding, dan
   * blijft de oorspronkelijke reden (`lastError`/`lastCode`) staan voor
   * diagnose. Geeft `true` als de run moet stoppen (FIFO): er is een gewone,
   * niet-geparkeerde fout.
   */
  const markFailed = (
    failed: readonly OutboxEntry[],
    result: ApplyResult,
  ): boolean => {
    const lastError = result.error ?? "Onbekende synchronisatiefout";
    // Uit een mislukte bundel is de schuldige rij niet bekend: nooit parkeren.
    const single = failed.length === 1;
    const permanent = isPermanentError(result.code);
    let stop = false;
    for (const entry of failed) {
      const rejections = !permanent
        ? 0
        : single
          ? (entry.rejections ?? 0) + 1
          : (entry.rejections ?? 0);
      const park =
        isParked(entry) || (single && rejections >= PARK_AFTER_ATTEMPTS);
      const keepReason = isParked(entry) && !permanent;
      const next: FailureState = {
        attempts: entry.attempts + 1,
        rejections,
        lastError: keepReason ? entry.lastError : lastError,
        lastCode: keepReason ? (entry.lastCode ?? null) : result.code,
      };
      if (entry.type === "task.create")
        next.refusedOnly = (permanent && neverArrived(entry)) || undefined;
      if (park) next.parkedAt = entry.parkedAt ?? new Date().toISOString();
      updated.set(entry.opId, next);
      if (park) block(entry);
      else stop = true;
    }
    return stop;
  };

  /**
   * Bewaart de wachtrij en de sync-meta en geeft het resultaat van de run.
   * `failure` = de fout die de run stopte. Blijven er geparkeerde operaties
   * over, dan is de run wel `ok` (niets houdt de rest op), maar geen schone
   * sync: de reden van de eerste geparkeerde wordt de fout en het tijdstip
   * van de laatste sync blijft staan. Paste het parkeren niet in de opslag, dan
   * telt de weigering als de fout die de run stopte: zo volgt er een retry met
   * backoff en geen pull over de lokale wijziging heen (LST-0119).
   * Het tijdstip van de lijsten blijft altijd staan: het geldt voor beide
   * wachtrijen, dus `useSync` schrijft het (LST-0120).
   */
  const finish = (
    stoppedBy: string | null,
    missingTable = false,
  ): FlushResult => {
    // Gewist: niets opnieuw aanmaken, geen wachtrij en geen meta (LST-0058).
    if (isCleared()) {
      return {
        ok: stoppedBy === null,
        error: stoppedBy,
        syncedCount,
        queuedCount: 0,
        parkedCount: 0,
        missingTable,
        queue: [],
        cleared: true,
      };
    }
    const settled = takeOutSent();
    const nextQueue = settled.after;
    const parked = nextQueue.filter(isParked);
    const notParked = nextQueue.find(
      (entry) => !isParked(entry) && updated.get(entry.opId)?.parkedAt,
    );
    const failure =
      stoppedBy ??
      (notParked ? (updated.get(notParked.opId)?.lastError ?? null) : null);
    const error =
      failure ??
      (parked.length > 0
        ? parked[0]!.lastError || "Onbekende synchronisatiefout" // of SENDING
        : null);
    const meta: SyncMeta =
      kind === "tasks" && error === null && !missingTable
        ? { lastSyncedAt: new Date().toISOString(), lastError: null }
        : {
            lastSyncedAt: store.loadMeta(userId, backend).lastSyncedAt,
            lastError: error,
          };
    // Best effort, zoals `markSynced` (§7.5), en pas na de kopie: een oud
    // tijdstip is minder erg dan een verstuurde wijziging die kwijtraakt.
    // Gestopt door een wissel van account: geen sync, en ook geen fout.
    if (isCurrent())
      storageWasFull(() => store.saveMeta(userId, meta, backend));
    return {
      ok: failure === null,
      error,
      syncedCount,
      // Meestal leeg; niet leeg als er iets geparkeerd is, iets wacht, of er
      // tijdens het versturen iets is gewijzigd (gaat met de volgende run mee).
      queuedCount: nextQueue.length,
      parkedCount: parked.length,
      missingTable,
      queue: nextQueue,
    };
  };

  /**
   * Bestaat de `tasks`- of `todo_lists`-tabel nog niet (LST-0039/0050)?
   * Alleen voor de taakwachtrij:
   * dan stopt de run zonder iets te markeren (geen poging, geen weigering,
   * nooit parkeren) en zonder fout. De lijsten merken er niets van.
   */
  const waitsForTable = (result: ApplyResult): boolean =>
    kind === "tasks" && isMissingTable(result.code);

  const succeeded = (entries: readonly OutboxEntry[]): void => {
    done.push(...entries);
    syncedCount += entries.length;
    // Een geparkeerde operatie die alsnog lukt, gaat meteen uit de opslag:
    // anders kan de gebruiker haar nog weggooien, met alles wat erachter wacht
    // (LST-0070). Is de opslag gewist, dan blijft ze leeg.
    if (entries.some(isParked) && backend.getItem(store.key(userId)) !== null) {
      takeOutSent();
    }
  };

  /**
   * Wat de gebruiker intussen weggooide (LST-0070) gaat de deur niet meer uit;
   * wat daardoor veranderde, gaat in zijn nieuwe vorm. Is de opslag gewist
   * (uitloggen), dan maakt de run af wat hij al had.
   */
  const dropDiscarded = (): void => {
    if (backend.getItem(store.key(userId)) === null) return;
    const stored = new Map(
      store.load(userId, backend).map((entry) => [entry.opId, entry]),
    );
    const left = pending.flatMap((entry) => stored.get(entry.opId) ?? []);
    pending.splice(0, pending.length, ...left);
  };

  /**
   * Gewisseld of uitgelogd terwijl dit onderweg was (LST-0128)? Dan stopt de
   * run en telt het antwoord niet, ook niet als het goed lijkt: zonder sessie
   * raakt een update niets en geeft de server toch geen fout. Alleen een create
   * die is aangekomen of dat kan zijn, telt wel, anders voegt `compactOutbox`
   * er een latere wijziging in, die de server met de dubbele create negeert.
   * Gelukt is zeker aangekomen: de server weigert hem zonder de eigen sessie.
   */
  const stopped = (
    entries: readonly OutboxEntry[],
    result: ApplyResult,
  ): boolean => {
    if (isCurrent()) return false;
    if (entries.every((entry) => primaryKeyOf(entry) !== null)) {
      if (result.ok || isAlreadyCreated(entries, result)) succeeded(entries);
      else if (result.unanswered) markFailed(entries, result);
    }
    return true;
  };

  for (;;) {
    dropDiscarded();
    // Opeenvolgende creates/deletes gaan samen in één request (§7.3); wat
    // achter een geparkeerde operatie wacht, slaan we over (#10).
    const batch = nextBatch(readyEntries(pending, blocked));
    if (batch.length === 0) break;
    const sent = new Set(batch.map((entry) => entry.opId));
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (sent.has(pending[i]!.opId)) pending.splice(i, 1);
    }

    if (!prepare(batch)) return finish(null);
    const result = await applyBatch(batch, userId, client, isCurrent);
    if (stopped(batch, result)) return finish(null);
    if (result.ok || isAlreadyCreated(batch, result)) {
      succeeded(batch);
      continue;
    }
    if (waitsForTable(result)) {
      notArrived(batch);
      return finish(null, true);
    }

    if (batch.length > 1 && result.code === UNIQUE_VIOLATION) {
      // Eén bestaande rij laat de hele insert mislukken. Los opnieuw versturen:
      // alleen de echte duplicaten vallen weg, de rest komt alsnog aan.
      notArrived(batch);
      for (const entry of batch) {
        if (!prepare([entry])) return finish(null);
        const single = await applyEntry(entry, userId, client, isCurrent);
        if (stopped([entry], single)) return finish(null);
        if (single.ok || isAlreadyCreated([entry], single)) {
          succeeded([entry]);
          continue;
        }
        if (waitsForTable(single)) {
          notArrived([entry]);
          return finish(null, true);
        }
        // Alleen deze markeren; de nog niet geprobeerde blijven ongemoeid.
        if (markFailed([entry], single)) return finish(single.error);
      }
      continue;
    }

    // Een mislukte bundel markeert al zijn operaties; ze blijven op hun plek
    // (de kop van wat nog moet), het verstuurde gaat eruit. Geparkeerd: door.
    if (markFailed(batch, result)) {
      return finish(result.error ?? "Onbekende synchronisatiefout");
    }
  }

  return finish(null);
}

/** Maximale wachttijd per server-actie voordat we de verbinding opgeven. */
const REQUEST_TIMEOUT_MS = 10_000;

/** Een request met timeout (zie `withTimeout`). */
interface TimedRequest<T> {
  /** Het antwoord, of een "timeout"-fout als het niet op tijd kwam. */
  result: Promise<T>;
  /** Vervult zodra het request écht klaar is (ook na een timeout); reject nooit. */
  ended: Promise<void>;
}

/**
 * Start een request met een `AbortSignal` en een timeout (#8). Komt het
 * antwoord niet op tijd, dan wordt het request afgebroken (`abort()`) en
 * rejecten we met "timeout". Het request zelf blijft afhandelbaar (handlers
 * zijn attacht), dus nooit een unhandled rejection; zijn late antwoord wordt
 * genegeerd. `ended` laat zien wanneer het request echt gestopt is.
 */
function withTimeout<T>(
  run: (signal: AbortSignal) => PromiseLike<T>,
  ms: number,
): TimedRequest<T> {
  const controller = new AbortController();
  const request = Promise.resolve().then(() => run(controller.signal));
  const ended = request.then(
    () => undefined,
    () => undefined,
  );
  const result = new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error("timeout"));
    }, ms);
    request.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
  return { result, ended };
}

/** Vervult met `true` als `promise` binnen `ms` klaar is, anders `false`. */
function endsWithin(promise: Promise<void>, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    void promise.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/**
 * Per client het laatst gestarte schrijfrequest (zijn `ended`). Een nieuw
 * request wacht daarop, zodat er nooit twee tegelijk lopen: ook niet als het
 * vorige een timeout kreeg en nog niet gestopt is (#8). Per client (niet
 * globaal), zodat een andere client — bv. in de tests — los staat.
 */
const lastWrite = new WeakMap<object, Promise<void>>();

/** Resultaat van één server-actie; reject nooit. */
interface ApplyResult {
  ok: boolean;
  /** Leesbare NL-tekst (§7.5), of `null` bij succes. */
  error: string | null;
  /** Postgres/PostgREST-foutcode als de server die gaf (bv. `23505`). */
  code: string | null;
  /** Ruwe servermelding, alleen om de constraint te herkennen; nooit tonen. */
  detail: string | null;
  /** Verstuurd, maar de database gaf geen antwoord: kan zijn aangekomen. */
  unanswered?: boolean;
}

/** Postgres: unique-constraint geschonden. */
const UNIQUE_VIOLATION = "23505";

/** Primary key van de tabel waarin een create-operatie een rij aanmaakt. */
function primaryKeyOf(entry: OutboxEntry): string | null {
  if (entry.type === "item.create") return "list_items_pkey";
  if (entry.type === "list.create") return "lists_pkey";
  if (entry.type === "task.create") return "tasks_pkey";
  if (entry.type === "todo_list.create") return "todo_lists_pkey";
  return null;
}

/**
 * Moet na een herstart bekend zijn dat deze operatie misschien al is
 * aangekomen (`SENDING`)?
 * - Een create: de server negeert een herhaalde, dus wat erin gevouwen is, komt
 *   nooit aan (LST-0109).
 * - Een taak die van lijst wisselt, of misschien (oudere wachtrij): na
 *   samenvoegen met de weg terug lijkt hij nooit weg geweest. Gaat die lijst
 *   dan weg, dan blijft de taak op de server in de andere staan (LST-0118).
 *
 * Ook bij een herhaling na een weigering: `compactOutbox` mag een geweigerde
 * wijziging vervangen, een misschien aangekomen niet (LST-0114).
 *
 * Al het andere doet bij een tweede keer versturen gewoon zijn werk.
 */
function needsMarker(entry: OutboxEntry): boolean {
  if (entry.type === "task.update")
    return entry.fromTodoListId !== entry.task.todoListId;
  return primaryKeyOf(entry) !== null;
}

/**
 * De tabel bestaat niet (PostgREST `PGRST205`: niet in de schema-cache;
 * Postgres `42P01`: undefined_table). Voor taken een deploy-gat (LST-0039):
 * `supabase/tasks.sql` is nog niet uitgevoerd.
 */
function isMissingTable(code: string | null): boolean {
  return code === "PGRST205" || code === "42P01";
}

/**
 * Bestaat de rij van deze ene create al op de server (23505 op de primary
 * key)? Dan is een eerdere poging aangekomen (bv. na een timeout of een
 * gekilde app) en is de operatie gewoon gelukt. Andere constraints en fouten
 * tellen niet.
 */
function isAlreadyCreated(
  batch: readonly OutboxEntry[],
  result: ApplyResult,
): boolean {
  const [entry] = batch;
  if (batch.length !== 1 || !entry) return false;
  const pkey = primaryKeyOf(entry);
  return (
    pkey !== null &&
    result.code === UNIQUE_VIOLATION &&
    (result.detail?.includes(pkey) ?? false)
  );
}

/** Past één outbox-entry toe op Supabase. Reject NOOIT (AGENTS.md §7.5/D2). */
async function applyEntry(
  entry: OutboxEntry,
  userId: string,
  client: SupabaseClient<Database>,
  isCurrent: () => boolean,
): Promise<ApplyResult> {
  return guarded(client, isCurrent, (signal) =>
    applyToClient(entry, userId, client, signal),
  );
}

/** De rij van een `task.create` zoals `tasks` hem verwacht (met eigenaar). */
function taskRow(task: Task, userId: string) {
  return {
    id: task.id,
    owner_id: userId,
    todo_list_id: task.todoListId,
    name: task.name,
    description: task.description,
    planned_date: task.plannedDate,
    position: task.position,
    completed_at: task.completedAt,
    completed_on: task.completedOn,
    created_at: task.createdAt,
    updated_at: task.updatedAt,
  };
}

/** De rij van een `item.create` zoals `list_items` hem verwacht. */
function itemRow(entry: Extract<OutboxEntry, { type: "item.create" }>) {
  return {
    id: entry.item.id,
    list_id: entry.item.listId,
    text: entry.item.text,
    done: entry.item.done,
    position: entry.item.position,
  };
}

/**
 * Creates zijn idempotent (§7.3): bestaat de rij al, dan doet de server niets
 * (`ON CONFLICT (id) DO NOTHING`) en overschrijft hij hem ook niet. Een
 * herhaalde create na een timeout slaagt zo gewoon.
 */
const IGNORE_EXISTING = { onConflict: "id", ignoreDuplicates: true } as const;

/**
 * Past een groep operaties toe (zie `nextBatch`): één operatie zoals altijd,
 * meerdere `item.create` als één (idempotente) insert, meerdere `item.delete`
 * van één lijst als één delete. Reject nooit.
 */
async function applyBatch(
  batch: readonly OutboxEntry[],
  userId: string,
  client: SupabaseClient<Database>,
  isCurrent: () => boolean,
): Promise<ApplyResult> {
  const [first] = batch;
  if (!first) return { ok: true, error: null, code: null, detail: null };
  if (batch.length === 1) return applyEntry(first, userId, client, isCurrent);

  return guarded(client, isCurrent, async (signal) => {
    if (first.type === "item.create") {
      const rows = batch.flatMap((entry) =>
        entry.type === "item.create" ? [itemRow(entry)] : [],
      );
      const res = await client
        .from("list_items")
        .upsert(rows, IGNORE_EXISTING)
        .abortSignal(signal);
      return res.error;
    }
    if (first.type === "item.delete") {
      const ids = batch.flatMap((entry) =>
        entry.type === "item.delete" ? [entry.itemId] : [],
      );
      // Altijd met id-filter (geen bulk-wipe) én op de lijst (defense in depth).
      const res = await client
        .from("list_items")
        .delete()
        .in("id", ids)
        .eq("list_id", first.listId)
        .abortSignal(signal);
      return res.error;
    }
    if (first.type === "task.create") {
      const rows = batch.flatMap((entry) =>
        entry.type === "task.create" ? [taskRow(entry.task, userId)] : [],
      );
      const res = await client
        .from("tasks")
        .upsert(rows, IGNORE_EXISTING)
        .abortSignal(signal);
      return res.error;
    }
    if (first.type === "task.delete") {
      const ids = batch.flatMap((entry) =>
        entry.type === "task.delete" ? [entry.taskId] : [],
      );
      // Altijd met id-filter (geen bulk-wipe) én op de eigenaar.
      const res = await client
        .from("tasks")
        .delete()
        .in("id", ids)
        .eq("owner_id", userId)
        .abortSignal(signal);
      return res.error;
    }
    // `nextBatch` bundelt niets anders; voor de zekerheid één voor één.
    for (const entry of batch) {
      const error = await applyToClient(entry, userId, client, signal);
      if (error) return error;
    }
    return null;
  });
}

/**
 * Voert een server-actie uit met timeout en leesbare NL-fout; reject nooit
 * (AGENTS.md §7.5/D2). Nooit twee schrijfrequests van één client tegelijk
 * (#8): eerst wachten tot het vorige gestopt is.
 */
async function guarded(
  client: SupabaseClient<Database>,
  isCurrent: () => boolean,
  run: (signal: AbortSignal) => PromiseLike<RawError>,
): Promise<ApplyResult> {
  // De plek in de rij meteen (synchroon) innemen, zodat een gelijktijdige
  // aanroep achter dit request aansluit en niet naast het vorige gaat lopen.
  const previous = lastWrite.get(client);
  let markEnded!: () => void;
  lastWrite.set(client, new Promise<void>((resolve) => (markEnded = resolve)));
  let sent = false;
  try {
    // Het vorige request kreeg bv. een timeout en is afgebroken, maar loopt
    // mogelijk nog (de server kan hem al verwerken). Niet een tweede kopie
    // ernaast starten: wachten tot hij stopt. Stopt hij ook niet binnen de
    // timeout, dan deze poging als timeout laten mislukken zonder te versturen;
    // de backoff probeert het later opnieuw.
    if (previous && !(await endsWithin(previous, REQUEST_TIMEOUT_MS))) {
      // Niets verstuurd: wie na ons komt, wacht nog steeds op het vorige.
      void previous.then(markEnded);
      throw new Error("timeout");
    }
    // Tijdens het wachten gewisseld van account: niet meer versturen (LST-0128).
    if (!isCurrent()) {
      markEnded();
      throw new Error("timeout");
    }

    // D2-fix (fase D): een hangende network-request mag de flush nooit kunnen
    // blokkeren (anders blijft `runFlush` op "syncing" hangen). Na de timeout
    // wordt het request afgebroken, de entry als mislukt gemarkeerd en gaat
    // de backoff-cyclus verder.
    sent = true;
    const { result, ended } = withTimeout(run, REQUEST_TIMEOUT_MS);
    void ended.then(markEnded);
    const error = await result;
    return error
      ? {
          ok: false,
          error: toUserFacingError(error),
          code: error.code ?? null,
          detail: error.message,
          // Een fout zonder code komt van het netwerk of een tussenstation.
          unanswered: !error.code,
        }
      : { ok: true, error: null, code: null, detail: null };
  } catch (err) {
    // Netwerk weg (bv. `TypeError: Failed to fetch`) of timeout: supabase-js
    // gooit hier i.p.v. een error-object terug te geven. Map naar leesbare
    // NL-tekst; de rejection mag nooit doorslaan naar `flushOutbox`/`runFlush`.
    return {
      ok: false,
      error: toUserFacingError(err),
      code: null,
      detail: null,
      unanswered: sent,
    };
  }
}

type RawError = { message: string; code?: string } | null;

/**
 * Per client en per SQL-script: bestaan de reorder-functies? `false` zodra de
 * server meldt dat er een niet is; dan direct de terugval, zonder eerst elke
 * keer een mislukte aanroep. Per script, want die worden los uitgevoerd:
 * `reorder_items`/`reorder_lists` staan samen in `reorder.sql`,
 * `reorder_tasks` en `reorder_todo_lists` in `tasks.sql` (LST-0039/0050); een
 * ontbrekende functie uit het ene script zegt niets over het andere. Per client (niet globaal), zodat een andere
 * client — bv. in de tests — opnieuw kijkt.
 */
const rpcAvailable = new WeakMap<object, Map<string, boolean>>();

type ReorderScript = "reorder.sql" | "tasks.sql";

/** De server kent de functie niet (nog niet uitgevoerd in Supabase). */
function isMissingFunction(error: RawError): boolean {
  return error?.code === "PGRST202" || error?.code === "42883";
}

/**
 * Volgorde opslaan via de databasefunctie: één request, alles of niets
 * (§7.3). Bestaat de functie (nog) niet, dan de oude manier: één update per
 * item. Zo werkt de app vóór én na het uitvoeren van het script.
 */
async function reorderViaRpc(
  client: SupabaseClient<Database>,
  script: ReorderScript,
  viaRpc: () => PromiseLike<{ error: RawError }>,
  perRow: () => Promise<RawError>,
): Promise<RawError> {
  let known = rpcAvailable.get(client);
  if (!known) {
    known = new Map();
    rpcAvailable.set(client, known);
  }
  if (known.get(script) !== false) {
    const { error } = await viaRpc();
    if (!isMissingFunction(error)) {
      known.set(script, true);
      return error;
    }
    known.set(script, false);
  }
  return perRow();
}

/** Voert één outbox-entry uit; geeft de raw Supabase-fout terug (of null). */
async function applyToClient(
  entry: OutboxEntry,
  userId: string,
  client: SupabaseClient<Database>,
  signal: AbortSignal,
): Promise<RawError> {
  // Elk pad zet hem, ook een onbekend type (dat telt nooit als verstuurd).
  let error: RawError;

  switch (entry.type) {
    case "list.create": {
      // Bestaat de lijst al, dan blijft hij (en zijn titel) zoals hij is.
      const res = await client
        .from("lists")
        .upsert(
          {
            id: entry.listId,
            owner_id: userId,
            title: entry.title,
          },
          IGNORE_EXISTING,
        )
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "list.update": {
      const res = await client
        .from("lists")
        .update({ title: entry.title })
        .eq("id", entry.listId)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "list.delete": {
      const res = await client
        .from("lists")
        .delete()
        .eq("id", entry.listId)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "item.create": {
      const res = await client
        .from("list_items")
        .upsert(itemRow(entry), IGNORE_EXISTING)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "item.update": {
      const res = await client
        .from("list_items")
        .update({
          text: entry.item.text,
          done: entry.item.done,
          position: entry.item.position,
        })
        .eq("id", entry.item.id)
        .eq("list_id", entry.item.listId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "item.delete": {
      const res = await client
        .from("list_items")
        .delete()
        .eq("id", entry.itemId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "list.reorder": {
      error = await reorderViaRpc(
        client,
        "reorder.sql",
        () =>
          client
            .rpc("reorder_lists", { p_list_ids: entry.listIds })
            .abortSignal(signal),
        async () => {
          const updates = entry.listIds.map((listId, position) =>
            client
              .from("lists")
              .update({ position })
              .eq("id", listId)
              .eq("owner_id", userId)
              .abortSignal(signal),
          );
          const results = await Promise.all(updates);
          return results.find((r) => r.error)?.error ?? null;
        },
      );
      break;
    }
    case "item.reorder": {
      error = await reorderViaRpc(
        client,
        "reorder.sql",
        () =>
          client
            .rpc("reorder_items", {
              p_list_id: entry.listId,
              p_item_ids: entry.itemIds,
            })
            .abortSignal(signal),
        async () => {
          const updates = entry.itemIds.map((itemId, position) =>
            client
              .from("list_items")
              .update({ position })
              .eq("id", itemId)
              .eq("list_id", entry.listId)
              .abortSignal(signal),
          );
          const results = await Promise.all(updates);
          return results.find((r) => r.error)?.error ?? null;
        },
      );
      break;
    }
    case "task.create": {
      const res = await client
        .from("tasks")
        .upsert(taskRow(entry.task, userId), IGNORE_EXISTING)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "task.update": {
      // De hele bewerkbare rij (last write wins, zoals items); de tijden zet
      // het apparaat zelf (`useTasks`).
      const { task } = entry;
      const res = await client
        .from("tasks")
        .update({
          todo_list_id: task.todoListId,
          name: task.name,
          description: task.description,
          planned_date: task.plannedDate,
          position: task.position,
          completed_at: task.completedAt,
          completed_on: task.completedOn,
          updated_at: task.updatedAt,
        })
        .eq("id", task.id)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "task.delete": {
      const res = await client
        .from("tasks")
        .delete()
        .eq("id", entry.taskId)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "task.reorder": {
      error = await reorderViaRpc(
        client,
        "tasks.sql",
        () =>
          client
            .rpc("reorder_tasks", { p_task_ids: entry.taskIds })
            .abortSignal(signal),
        async () => {
          const updates = entry.taskIds.map((taskId, position) =>
            client
              .from("tasks")
              .update({ position })
              .eq("id", taskId)
              .eq("owner_id", userId)
              .abortSignal(signal),
          );
          const results = await Promise.all(updates);
          return results.find((r) => r.error)?.error ?? null;
        },
      );
      break;
    }
    case "todo_list.create": {
      // Bestaat de lijst al, dan blijft hij (en zijn titel) zoals hij is.
      const { todoList } = entry;
      const res = await client
        .from("todo_lists")
        .upsert(
          {
            id: todoList.id,
            owner_id: userId,
            title: todoList.title,
            created_at: todoList.createdAt,
            updated_at: todoList.updatedAt,
          },
          IGNORE_EXISTING,
        )
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "todo_list.update": {
      const { todoList } = entry;
      const res = await client
        .from("todo_lists")
        .update({ title: todoList.title, updated_at: todoList.updatedAt })
        .eq("id", todoList.id)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "todo_list.delete": {
      // De server verwijdert de taken van de lijst mee (cascade).
      const res = await client
        .from("todo_lists")
        .delete()
        .eq("id", entry.todoListId)
        .eq("owner_id", userId)
        .abortSignal(signal);
      error = res.error;
      break;
    }
    case "todo_list.reorder": {
      error = await reorderViaRpc(
        client,
        "tasks.sql",
        () =>
          client
            .rpc("reorder_todo_lists", { p_todo_list_ids: entry.todoListIds })
            .abortSignal(signal),
        async () => {
          const updates = entry.todoListIds.map((todoListId, position) =>
            client
              .from("todo_lists")
              .update({ position })
              .eq("id", todoListId)
              .eq("owner_id", userId)
              .abortSignal(signal),
          );
          const results = await Promise.all(updates);
          return results.find((r) => r.error)?.error ?? null;
        },
      );
      break;
    }
    default: {
      // Een type dat deze versie niet kent: nooit als verstuurd tellen (dan
      // zou hij stil uit de wachtrij verdwijnen). Een weigering zonder
      // request; na `PARK_AFTER_ATTEMPTS` keer wordt hij geparkeerd.
      const type = (entry as { type?: unknown }).type;
      error = {
        message: `Onbekend operatietype: ${String(type)}`,
        code: UNKNOWN_OPERATION_CODE,
      };
    }
  }

  return error;
}

/** Een select op één tabel; `selectAll` bepaalt de volgorde en de cursor. */
interface PagedQuery extends PromiseLike<{
  data: unknown;
  error: { message: string; code?: string } | null;
  count?: number | null;
}> {
  order(column: "id"): this;
  gt(column: "id", value: string): this;
}

/**
 * Haalt álle rijen van een select op, ook boven de rijlimiet van de server
 * (LST-0078). Die limiet kapt een antwoord af zonder fout; daarom vraagt elke
 * select om het totaal (`count: "exact"`), dat er niet door wordt begrensd.
 * Past alles in één antwoord, dan blijft het bij één request.
 *
 * Verder bladeren gaat op `id` (uniek, wijzigt nooit) en niet op een offset:
 * schuiven rijen tussen twee pagina's, dan komt er niets dubbel en raakt er
 * niets kwijt. De `count` telt wat er vanaf de cursor nog is, van hetzelfde
 * moment als de pagina. Zonder bruikbare `count` is een antwoord nooit bewezen
 * compleet: dan bladeren tot een lege pagina.
 *
 * Een fout op de eerste pagina komt terug als `error`. Elke latere fout, een
 * timeout en een antwoord dat niet compleet te krijgen is, zijn een exception:
 * een half antwoord gaat nooit naar de caller.
 */
async function selectAll<Row extends { id: string }>(
  query: (signal: AbortSignal) => PagedQuery,
  after: string | null = null,
): Promise<{
  rows: Row[];
  error: { message: string; code?: string } | null;
}> {
  const rows: Row[] = [];
  let cursor = after;
  for (let first = true; ; first = false) {
    const { data, error, count } = await withTimeout((signal) => {
      const page = query(signal).order("id");
      return cursor === null ? page : page.gt("id", cursor);
    }, REQUEST_TIMEOUT_MS).result;
    if (error && first) return { rows: [], error };
    if (error) throw new Error(`${error.message} ${error.code ?? ""}`);

    // Geen fout maar ook geen lijst (LST-0135): niet van de database. Als lege
    // lijst zou dit alles op het apparaat wissen.
    if (!Array.isArray(data)) throw new Error("no rows");
    const received = data as Row[];
    rows.push(...received);
    const complete = Number.isInteger(count)
      ? received.length >= count!
      : received.length === 0;
    if (complete) return { rows, error: null };

    // Er is meer, maar deze pagina brengt ons niet verder: nooit eindeloos
    // opnieuw vragen.
    const last = received.at(-1)?.id;
    if (last === undefined || (cursor !== null && last <= cursor)) {
      throw new Error("incomplete");
    }
    cursor = last;
  }
}

interface ServerItem {
  id: string;
  list_id: string;
  text: string;
  done: boolean;
  position: number;
  created_at: string;
}

/** De vorm die Supabase teruggeeft bij het opvragen van lijsten + items. */
interface ServerList {
  id: string;
  title: string;
  position: number;
  created_at: string;
  items: ServerItem[];
  /** Het item met het hoogste id: ontbreekt het in `items`, dan is er meer. */
  last_item: Array<{ id: string }>;
}

const ITEM_COLUMNS = "id,list_id,text,done,position,created_at";

/** Server-rij → domeinmodel; items gesorteerd op `position`. */
function toDomainList(row: ServerList): List {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    items: [...row.items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        listId: item.list_id,
        text: item.text,
        done: item.done,
        position: item.position,
        createdAt: item.created_at,
      })),
  };
}

/** Haalt de lijsten van één gebruiker op, expliciet gefilterd op `owner_id`. */
export async function pullListsFromServer(
  userId: string,
  client: SupabaseClient<Database>,
): Promise<{ data: List[]; error: string | null }> {
  try {
    // Items komen via de geneste relatie mee; RLS schermt ook daar af.
    // De expliciete `.eq("owner_id", userId)` is de eerste verdedigingslaag
    // (defense in depth, zie AGENTS.md §7.1).
    // Net als bij `applyEntry`: een hangende/afgebroken request mag hydrate en
    // refreshData niet kunnen blokkeren; daarom ook hier een timeout.
    // Na de timeout wordt het request ook afgebroken (#8).
    // Twee keer `list_items`, elk onder een eigen alias: op de tabelnaam zelf
    // is niet te zeggen voor welke van de twee een `order` of `limit` geldt.
    const { rows, error } = await selectAll<ServerList>((signal) =>
      client
        .from("lists")
        .select(
          `id,title,position,created_at,items:list_items(${ITEM_COLUMNS}),last_item:list_items(id)`,
          { count: "exact" },
        )
        .eq("owner_id", userId)
        .order("id", { referencedTable: "items" })
        .order("id", { referencedTable: "last_item", ascending: false })
        .limit(1, { referencedTable: "last_item" })
        .abortSignal(signal),
    );
    if (error) return { data: [], error: toUserFacingError(error) };

    // De rijlimiet geldt ook voor de items van elke lijst apart. Ze komen op
    // `id`, dus wat ontbreekt zit altijd achter het laatste ontvangen item.
    for (const row of rows) {
      const received = new Set(row.items.map((item) => item.id));
      if (row.last_item.every((item) => received.has(item.id))) continue;
      const rest = await selectAll<ServerItem>(
        (signal) =>
          client
            .from("list_items")
            .select(ITEM_COLUMNS, { count: "exact" })
            .eq("list_id", row.id)
            .abortSignal(signal),
        row.items.at(-1)?.id ?? null,
      );
      if (rest.error) return { data: [], error: toUserFacingError(rest.error) };
      row.items.push(...rest.rows);
    }

    rows.sort(
      (a, b) =>
        a.position - b.position ||
        b.created_at.localeCompare(a.created_at) ||
        a.id.localeCompare(b.id),
    );
    return { data: rows.map(toDomainList), error: null };
  } catch (err) {
    // Netwerk weg / timeout: nooit een rejection doorslaan naar de caller.
    return { data: [], error: toUserFacingError(err) };
  }
}

export { TASK_WINDOW_DAYS };

const TASK_COLUMNS =
  "id,todo_list_id,name,description,planned_date,position,completed_at,completed_on,created_at,updated_at";

/** Resultaat van een taak-pull; reject nooit. */
interface TaskPullResult {
  data: Task[];
  /** Leesbare NL-tekst (§7.5), of `null`. */
  error: string | null;
  /** De `tasks`-tabel bestaat (nog) niet: stil overgeslagen (deploy-gat). */
  missingTable: boolean;
}

type TaskRowShape = Omit<TasksRow, "owner_id">;

/** Server-rij → domeinmodel. */
function toDomainTask(row: TaskRowShape): Task {
  return {
    id: row.id,
    todoListId: row.todo_list_id,
    name: row.name,
    description: row.description,
    plannedDate: row.planned_date,
    position: row.position,
    completedAt: row.completed_at,
    completedOn: row.completed_on,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Voert een taak-select uit met timeout; reject nooit. */
async function selectTasks(
  query: (signal: AbortSignal) => PagedQuery,
): Promise<TaskPullResult> {
  try {
    const { rows, error } = await selectAll<TaskRowShape>(query);
    if (error) {
      return isMissingTable(error.code ?? null)
        ? { data: [], error: null, missingTable: true }
        : { data: [], error: toUserFacingError(error), missingTable: false };
    }
    return {
      data: rows
        .sort(
          (a, b) =>
            a.position - b.position || a.created_at.localeCompare(b.created_at),
        )
        .map(toDomainTask),
      error: null,
      missingTable: false,
    };
  } catch (err) {
    return { data: [], error: toUserFacingError(err), missingTable: false };
  }
}

/**
 * De begrensde taak-pull (LST-0039): alle open taken plus de afgeronde met
 * `completed_on` in de laatste `TASK_WINDOW_DAYS` dagen vóór `today` (de
 * lokale datum van het apparaat). Expliciet op `owner_id` (§7.1).
 */
export function pullTasksFromServer(
  userId: string,
  client: SupabaseClient<Database>,
  today: string,
): Promise<TaskPullResult> {
  const cutoff = addDays(today, -TASK_WINDOW_DAYS);
  return selectTasks((signal) =>
    client
      .from("tasks")
      .select(TASK_COLUMNS, { count: "exact" })
      .eq("owner_id", userId)
      .or(`completed_on.is.null,completed_on.gte.${cutoff}`)
      .abortSignal(signal),
  );
}

/**
 * De afgeronde taken van één oudere dag (buiten het venster), alleen online.
 * Open taken staan altijd al in de cache.
 */
export function pullTasksForDay(
  userId: string,
  client: SupabaseClient<Database>,
  date: string,
): Promise<TaskPullResult> {
  return selectTasks((signal) =>
    client
      .from("tasks")
      .select(TASK_COLUMNS, { count: "exact" })
      .eq("owner_id", userId)
      .eq("completed_on", date)
      .abortSignal(signal),
  );
}

/** Resultaat van een takenlijst-pull (LST-0050); reject nooit. */
interface TodoListPullResult {
  data: TodoList[];
  /** Leesbare NL-tekst (§7.5), of `null`. */
  error: string | null;
  /** De `todo_lists`-tabel bestaat (nog) niet: stil overgeslagen (deploy-gat). */
  missingTable: boolean;
}

type TodoListRowShape = Omit<TodoListsRow, "owner_id">;

/** Server-rij → domeinmodel (de volgorde wordt de volgorde in de array). */
function toDomainTodoList(row: TodoListRowShape): TodoList {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * De takenlijsten van één gebruiker (LST-0050), expliciet op `owner_id`
 * (§7.1), op `position` en dan nieuwste eerst, zoals de lijsten. Bestaat de
 * tabel nog niet, dan stil overslaan (`missingTable`).
 */
export async function pullTodoListsFromServer(
  userId: string,
  client: SupabaseClient<Database>,
): Promise<TodoListPullResult> {
  try {
    const { rows, error } = await selectAll<TodoListRowShape>((signal) =>
      client
        .from("todo_lists")
        .select("id,title,position,created_at,updated_at", { count: "exact" })
        .eq("owner_id", userId)
        .abortSignal(signal),
    );
    if (error) {
      return isMissingTable(error.code ?? null)
        ? { data: [], error: null, missingTable: true }
        : { data: [], error: toUserFacingError(error), missingTable: false };
    }
    // Op `position`, dan nieuwste eerst, dan `id`.
    rows.sort(
      (a, b) =>
        a.position - b.position ||
        b.created_at.localeCompare(a.created_at) ||
        a.id.localeCompare(b.id),
    );
    return {
      data: rows.map(toDomainTodoList),
      error: null,
      missingTable: false,
    };
  } catch (err) {
    return { data: [], error: toUserFacingError(err), missingTable: false };
  }
}

/** Backoff in milliseconden bij een gefaalde operatie. */
export function backoffMs(attempts: number): number {
  return Math.min(1000 * 2 ** Math.max(0, attempts), 60_000);
}
