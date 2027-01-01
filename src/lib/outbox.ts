import {
  hasFailed,
  hasSendingMark,
  isParked,
  mayHaveArrived,
  type OutboxEntry,
  type OutboxOpPayload,
} from "../types/sync";
import { createId } from "./utils";

/**
 * Foutcode voor een operatie die deze app-versie niet kent (bv. uit een
 * nieuwere versie in een gedeelde wachtrij). Nooit als verstuurd tellen: hij
 * blijft staan en wordt na `PARK_AFTER_ATTEMPTS` keer geparkeerd (§7.3).
 */
export const UNKNOWN_OPERATION_CODE = "LIJSTJES_UNKNOWN_OP";

/**
 * Lege plek in een wachtende `task.reorder` (LST-0131): daar stond een taak
 * waarvan een nieuwere plek al verstuurd is, of in een create erachter staat
 * (LST-0143). De server slaat een onbekend id over, en de andere taken houden
 * hun index. Geen taak heeft dit id.
 */
export const SENT_PLACE = "00000000-0000-0000-0000-000000000000";

/**
 * De wachtrij zonder wat verstuurd is (`sentIds`, op `opId`). Een
 * `task.reorder` die moest wachten, kan door een nieuwere plek van een van zijn
 * taken ingehaald zijn. Alleen de reorders vóór die verstuurde operatie
 * krijgen daar `SENT_PLACE`; een latere is nieuwer en blijft zoals hij is.
 * Puur: de invoer wordt niet gewijzigd.
 */
export function withoutSent(
  queue: readonly OutboxEntry[],
  sentIds: ReadonlySet<string>,
): OutboxEntry[] {
  /** Taken met een verstuurde plek, van achter naar voren verzameld. */
  const placed = new Set<string>();
  const left: OutboxEntry[] = [];
  for (const entry of [...queue].reverse()) {
    if (sentIds.has(entry.opId)) {
      if (entry.type === "task.create" || entry.type === "task.update")
        placed.add(entry.task.id);
    } else if (entry.type === "task.reorder") {
      const taskIds = entry.taskIds.map((id) =>
        placed.has(id) ? SENT_PLACE : id,
      );
      left.push({ ...entry, taskIds });
    } else {
      left.push(entry);
    }
  }
  return left.reverse();
}

/**
 * Voegt wachtende operaties samen vlak vóór het versturen (§7.3), zodat er
 * minder requests nodig zijn. FIFO en afhankelijkheden blijven kloppen:
 *
 * - item aangemaakt, daarna gewijzigd → één `item.create` met de eindstand;
 * - item meerdere keren gewijzigd → alleen de laatste `item.update`;
 * - item aangemaakt en weer verwijderd → beide weg (de server zag het nooit);
 * - lijst aangemaakt en hernoemd → één `list.create` met de laatste titel;
 *   meerdere `list.update` → alleen de laatste;
 * - meerdere `item.reorder` van één lijst / meerdere `list.reorder` → alleen
 *   de laatste, op de plek van de laatste (dus ná de creates die hij noemt);
 * - taken (LST-0039) net als items, behalve een update naar een andere
 *   takenlijst: die schuift de create naar de plek van de update (LST-0056),
 *   zodat hij ná de create van zijn nieuwe lijst komt. Dat gebeurt ook als een
 *   `task.reorder` ertussen de taak noemt: de laatste plek wint (LST-0099). In
 *   elke reorder ervoor komt op die plek `SENT_PLACE` (LST-0143). Een
 *   `task.reorder` vervangt alleen een eerdere `task.reorder` van dezelfde
 *   takenlijst waarvan hij alle ids noemt (een reorder zet een deel van de
 *   taken, bv. één dag);
 *   een `todo_list.delete` die op de taak wacht, blijft ná de samengevoegde
 *   `task.update` (LST-0092);
 * - takenlijsten (LST-0050) net als lijsten: aangemaakt en hernoemd → één
 *   `todo_list.create`, aangemaakt en weer verwijderd → beide weg, meerdere
 *   `todo_list.reorder` → alleen de laatste.
 *
 * Alleen operaties die **nog nooit geprobeerd** zijn worden samengevoegd of
 * geschrapt. Een gefaalde operatie kan na een timeout tóch op de server zijn
 * aangekomen, en een create of verhuizing die verstuurd werd toen de app
 * dichtging ook (LST-0109, LST-0118); die blijft daarom ongemoeid en niets
 * wordt erin opgevouwen.
 * Alleen zijn plek kan veranderen: een `todo_list.delete` schuift ook dan mee
 * naar achteren (LST-0092), en een `task.reorder` kan ook dan `SENT_PLACE`
 * krijgen (LST-0143). Uitzonderingen; een delete zelf gaat altijd nog weg:
 *
 * - een verhuizing die alleen het merkteken heeft, vervalt als de taak daarna
 *   verwijderd is (LST-0118);
 * - een create vervalt ook als hij al geprobeerd is en het item of de taak
 *   daarna verwijderd is, met alles wat er nog achter wacht (LST-0106, LST-0129);
 * - een geweigerde `task.update` maakt plaats voor de volgende wijziging van die
 *   taak, en een `task.create` waarvan de lijst niet bestond gaat als nieuwe
 *   create met de stand van die wijziging (LST-0114).
 *
 * Puur: de invoer wordt niet gewijzigd.
 */
export function compactOutbox(queue: readonly OutboxEntry[]): OutboxEntry[] {
  const out: (OutboxEntry | null)[] = [];
  const fresh = (entry: OutboxEntry | null | undefined): boolean =>
    !!entry && !mayHaveArrived(entry);
  /** Index in `out` van de laatste operatie met deze sleutel die nog weg mag. */
  const last = new Map<string, number>();

  const remember = (key: string, entry: OutboxEntry): void => {
    last.set(key, out.length);
    out.push(entry);
  };
  const lookup = (key: string): number | undefined => {
    const index = last.get(key);
    const entry = (index !== undefined && out[index]) || null;
    return fresh(entry) || isReplaceable(entry) ? index : undefined;
  };
  /** Indexen in `out` van de `task.reorder`-operaties tot nu toe. */
  const taskReorders: number[] = [];
  const drop = (key: string): void => {
    const index = lookup(key);
    if (index !== undefined) out[index] = null;
    last.delete(key);
  };

  /**
   * De delete vervangt een al geprobeerde create van hetzelfde item of dezelfde
   * taak, met alles wat daar nog bij wacht (LST-0106, LST-0129). Weigert de
   * server de create blijvend, dan zou de delete er eeuwig achter wachten. De
   * delete zelf gaat altijd weg: de create kan toch zijn aangekomen.
   */
  const replaceTriedCreate = (type: "item" | "task", id: string): void => {
    const own = (entry: OutboxEntry | null): boolean =>
      !!entry && blockKeys(entry).includes(`${type}:${id}`);
    if (!out.some((entry) => own(entry) && entry?.type === `${type}.create`))
      return;
    out.forEach((entry, index) => {
      if (own(entry)) out[index] = null;
    });
  };

  for (const entry of queue) {
    if (!fresh(entry)) {
      // Misschien al aangekomen: precies zo laten staan.
      if (isReplaceable(entry))
        remember(`${entry.type}:${entry.task.id}`, entry);
      else out.push(entry);
      continue;
    }
    switch (entry.type) {
      case "item.create":
        remember(`item.create:${entry.item.id}`, entry);
        break;
      case "item.update": {
        const created = lookup(`item.create:${entry.item.id}`);
        const target = created !== undefined ? out[created] : null;
        if (target?.type === "item.create") {
          out[created!] = { ...target, item: entry.item };
          break;
        }
        drop(`item.update:${entry.item.id}`);
        remember(`item.update:${entry.item.id}`, entry);
        break;
      }
      case "item.delete": {
        drop(`item.update:${entry.itemId}`);
        if (lookup(`item.create:${entry.itemId}`) !== undefined) {
          drop(`item.create:${entry.itemId}`);
          break; // nooit op de server geweest: niets te verwijderen
        }
        replaceTriedCreate("item", entry.itemId);
        out.push(entry);
        break;
      }
      case "list.create":
        remember(`list.create:${entry.listId}`, entry);
        break;
      case "list.update": {
        const created = lookup(`list.create:${entry.listId}`);
        const target = created !== undefined ? out[created] : null;
        if (target?.type === "list.create") {
          out[created!] = { ...target, title: entry.title };
          break;
        }
        drop(`list.update:${entry.listId}`);
        remember(`list.update:${entry.listId}`, entry);
        break;
      }
      case "item.reorder":
        drop(`item.reorder:${entry.listId}`);
        remember(`item.reorder:${entry.listId}`, entry);
        break;
      case "list.reorder":
        drop("list.reorder");
        remember("list.reorder", entry);
        break;
      case "task.create":
        remember(`task.create:${entry.task.id}`, entry);
        break;
      case "task.update": {
        const created = lookup(`task.create:${entry.task.id}`);
        const target = created !== undefined ? out[created] : null;
        if (target?.type === "task.create") {
          const merged: OutboxEntry = fresh(target)
            ? { ...target, task: entry.task }
            : createOutboxEntry({ type: "task.create", task: entry.task });
          const reordered = out
            .slice(created! + 1)
            .some(
              (passed) =>
                passed?.type === "task.reorder" &&
                passed.taskIds.includes(entry.task.id),
            );
          if (target.task.todoListId === entry.task.todoListId && !reordered) {
            out[created!] = merged;
          } else {
            // Naar een andere takenlijst (LST-0056): die kan ná de taak zijn
            // aangemaakt, of de oude lijst kan nog wegvallen. De create gaat
            // daarom mee naar de plek van de update, ná alles waar hij nu
            // van afhangt. Een `task.reorder` die hij overslaat, slaat een
            // nog onbekend id gewoon over; de create draagt de eindpositie.
            // Noemt zo'n reorder de taak, dan ook binnen dezelfde lijst: ná
            // de create zou hij de oudere plek terugzetten (LST-0099).
            // Die reorders laten zijn plek los: komt de create aan maar het
            // antwoord niet, dan verandert de herhaling niets meer (LST-0143).
            out[created!] = null;
            out.forEach((earlier, index) => {
              if (earlier?.type !== "task.reorder") return;
              const taskIds = earlier.taskIds.map((id) =>
                id === entry.task.id ? SENT_PLACE : id,
              );
              out[index] = { ...earlier, taskIds };
            });
            remember(`task.create:${entry.task.id}`, merged);
          }
          break;
        }
        const earlier = lookup(`task.update:${entry.task.id}`);
        const replaced = earlier !== undefined ? out[earlier] : null;
        drop(`task.update:${entry.task.id}`);
        remember(
          `task.update:${entry.task.id}`,
          // De server kent de taak nog van vóór de eerste van de twee. Weet die
          // (oudere wachtrij) zijn herkomst niet, dan blijft hij onbekend.
          replaced?.type === "task.update"
            ? { ...entry, fromTodoListId: replaced.fromTodoListId }
            : entry,
        );
        if (earlier === undefined) break;
        // De vervallen update kan de verhuizing uit een intussen verwijderde
        // lijst zijn (LST-0092). Die delete schuift ongewijzigd mee tot ná
        // deze update, ook als hij al geprobeerd is; anders neemt de cascade
        // de taak mee. Na de delete noemt niets die lijst nog.
        const end = out.length;
        for (let index = earlier + 1; index < end; index += 1) {
          const passed = out[index];
          if (
            passed?.type === "todo_list.delete" &&
            passed.waitForTaskIds?.includes(entry.task.id)
          ) {
            out[index] = null;
            out.push(passed);
          }
        }
        break;
      }
      case "task.delete": {
        // Ook een verhuizing met alleen het merkteken (LST-0118): de delete
        // gaat op id, dus waar de server de taak nu heeft, maakt niet uit.
        // Bleef ze staan en weigert de server haar, dan komt de delete nooit
        // aan. Daarom vervalt ook een al geweigerde wijziging (LST-0114).
        out.forEach((earlier, index) => {
          if (
            earlier?.type === "task.update" &&
            earlier.task.id === entry.taskId &&
            (!hasFailed(earlier) || wasRefused(earlier))
          )
            out[index] = null;
        });
        const created = lookup(`task.create:${entry.taskId}`);
        if (created !== undefined && fresh(out[created])) {
          drop(`task.create:${entry.taskId}`);
          break; // nooit op de server geweest: niets te verwijderen
        }
        replaceTriedCreate("task", entry.taskId);
        out.push(entry);
        break;
      }
      case "task.reorder": {
        // Een reorder zet alleen de taken die hij noemt (één dag, of Niet
        // ingepland, van één lijst). Alleen een eerdere van dezelfde lijst die
        // hij helemaal dekt, is overbodig.
        const ids = new Set([...entry.taskIds, SENT_PLACE]);
        for (const index of taskReorders) {
          const earlier = out[index];
          if (
            fresh(earlier) &&
            earlier?.type === "task.reorder" &&
            earlier.todoListId === entry.todoListId &&
            earlier.taskIds.every((id) => ids.has(id))
          ) {
            out[index] = null;
          }
        }
        taskReorders.push(out.length);
        out.push(entry);
        break;
      }
      case "todo_list.create":
        remember(`todo_list.create:${entry.todoList.id}`, entry);
        break;
      case "todo_list.update": {
        const created = lookup(`todo_list.create:${entry.todoList.id}`);
        const target = created !== undefined ? out[created] : null;
        if (target?.type === "todo_list.create") {
          out[created!] = { ...target, todoList: entry.todoList };
          break;
        }
        drop(`todo_list.update:${entry.todoList.id}`);
        remember(`todo_list.update:${entry.todoList.id}`, entry);
        break;
      }
      case "todo_list.delete": {
        drop(`todo_list.update:${entry.todoListId}`);
        // Vangnet: `deleteTodoList` haalt de wachtende create zelf al uit de
        // wachtrij (`pruneQueueForTodoList`), dus deze tak draait nu niet. Hij
        // blijft staan zodat compactie ook klopt voor een queue die dat niet
        // deed; `outbox.todoLists.spec.ts` dekt hem.
        if (lookup(`todo_list.create:${entry.todoListId}`) !== undefined) {
          drop(`todo_list.create:${entry.todoListId}`);
          break; // nooit op de server geweest: niets te verwijderen
        }
        out.push(entry);
        break;
      }
      case "todo_list.reorder":
        drop("todo_list.reorder");
        remember("todo_list.reorder", entry);
        break;
      default:
        out.push(entry);
    }
  }

  return out.filter((entry): entry is OutboxEntry => entry !== null);
}

/** Maximaal zoveel operaties in één gebundeld request. */
export const MAX_BATCH_SIZE = 100;

/**
 * Nog nooit geprobeerd, of alleen tijdelijk mislukt (verbinding, verlopen
 * JWT). De foutcode beslist, net als bij parkeren (`isPermanentError`), nooit
 * de opgeslagen tekst: een andere formulering verandert niets (LST-0058). Een
 * geparkeerde operatie (#10) gaat altijd alleen.
 */
function isBatchable(entry: OutboxEntry): boolean {
  if (isParked(entry)) return false;
  return !hasFailed(entry) || !isPermanentError(entry.lastCode);
}

/**
 * De volgende groep operaties die samen in één request kan (§7.3), vanaf de
 * kop van `pending` (FIFO blijft dus gelden):
 * - opeenvolgende `item.create` → één insert met alle rijen;
 * - opeenvolgende `item.delete` van dezelfde lijst → één delete;
 * - opeenvolgende `task.create` / `task.delete` net zo (LST-0039).
 * Al het andere gaat alleen. Een operatie die de **server** blijvend weigerde
 * (`isPermanentError` op `lastCode`, bv. duplicaat of geen toegang) gaat ook
 * alleen, zodat één probleemgeval niet een hele bundel laat mislukken. Na een
 * netwerkfout, timeout of andere tijdelijke fout (ook zonder code) mag een
 * operatie wél weer mee in een bundel — anders zou na een offline periode
 * alles los worden verstuurd.
 */
export function nextBatch(pending: readonly OutboxEntry[]): OutboxEntry[] {
  const first = pending[0];
  if (!first) return [];
  const batch: OutboxEntry[] = [first];
  if (!isBatchable(first)) return batch;

  const fits = (entry: OutboxEntry): boolean => {
    if (!isBatchable(entry)) return false;
    if (first.type === "item.create") return entry.type === "item.create";
    if (first.type === "item.delete") {
      return entry.type === "item.delete" && entry.listId === first.listId;
    }
    if (first.type === "task.create") return entry.type === "task.create";
    if (first.type === "task.delete") return entry.type === "task.delete";
    return false;
  };

  for (let i = 1; i < pending.length && batch.length < MAX_BATCH_SIZE; i += 1) {
    const entry = pending[i];
    if (!entry || !fits(entry)) break;
    batch.push(entry);
  }
  return batch;
}

/** Maakt van een operatie een outbox-entry (nieuw `opId`, nog niet geprobeerd). */
export function createOutboxEntry(
  op: OutboxOpPayload,
  now: Date = new Date(),
): OutboxEntry {
  const entry: OutboxEntry = {
    ...op,
    opId: createId(),
    createdAt: now.toISOString(),
    attempts: 0,
    lastError: null,
  };
  return entry;
}

/** De wachtrij met deze operatie(s) erachter. Puur: `queue` wijzigt niet. */
export function withOps(
  queue: readonly OutboxEntry[],
  ops: OutboxOpPayload | readonly OutboxOpPayload[],
): OutboxEntry[] {
  return [...queue, ...[ops].flat().map((op) => createOutboxEntry(op))];
}

/** Hoort deze operatie bij lijst `listId` (de lijst zelf of een van haar items)? */
function touchesList(entry: OutboxEntry, listId: string): boolean {
  switch (entry.type) {
    case "item.create":
    case "item.update":
      return entry.item.listId === listId;
    case "list.reorder":
      return entry.listIds.includes(listId);
    case "task.create":
    case "task.update":
    case "task.delete":
    case "task.reorder":
    case "todo_list.create":
    case "todo_list.update":
    case "todo_list.delete":
    case "todo_list.reorder":
      return false;
    default:
      return entry.listId === listId;
  }
}

/**
 * Outbox zonder de operaties van een te verwijderen lijst. Anders volgen er na
 * `list.delete` nog FK-fouten, of worden er nét verwijderde items herschapen.
 * Een wachtende lijstvolgorde blijft staan zonder deze lijst, ook geparkeerd:
 * anders springen de andere lijsten terug (LST-0097). Noemt ze daarna nog
 * hooguit één lijst, dan zegt ze niets meer en vervalt ze.
 */
export function pruneQueueForList(
  queue: readonly OutboxEntry[],
  listId: string,
): OutboxEntry[] {
  return queue.flatMap((entry) => {
    if (!touchesList(entry, listId)) return [entry];
    if (entry.type !== "list.reorder") return [];
    const listIds = entry.listIds.filter((id) => id !== listId);
    return listIds.length > 1 ? [{ ...entry, listIds }] : [];
  });
}

/**
 * De taakwachtrij voor het verwijderen van een takenlijst (LST-0050), zonder
 * de operaties van de lijst zelf en de reorders van zijn taken. `taskIds` zijn
 * de taken die op het scherm in die lijst staan, plus de geweigerde die alleen
 * de wachtrij kent (LST-0111); hun wachtende wijzigingen vervallen ook, ook
 * geparkeerde.
 *
 * - **Al in deze lijst op de server:** de cascade verwijdert de taak mee.
 * - **Hierheen verhuisd door een wachtende wijziging:** op de server staat de
 *   taak mogelijk nog in zijn oude lijst, waar de cascade niet komt. Daarom
 *   komt er een `task.delete` achteraan (LST-0093). Een nog niet geprobeerde
 *   create blijft ervoor staan: bij een volle opslag ontbreekt `SENDING` en kan
 *   hij toch onderweg zijn. Is hij dat niet, dan haalt `compactOutbox` beide
 *   weg zonder request.
 * - **Oudere wachtrij zonder `fromTodoListId`:** de vorige wachtende operatie
 *   van de taak zegt waar hij stond. Is die er niet, dan is een verhuizing niet
 *   van een andere wijziging te onderscheiden en komt er geen `task.delete`:
 *   liever een taak te veel terug dan een taak kwijt.
 * - **Volgens de wachtrij naar een andere lijst** (eerder, of in een ander
 *   tabblad): de taak houdt zijn operaties. Die gaan vóór de delete de deur uit
 *   (FIFO), en is zo'n verhuizing geparkeerd, dan wacht de delete erachter
 *   (`waitForTaskIds`, zie `dependsOn`).
 *
 * `copiedElsewhere`: taken die in de opgeslagen kopie nog in een andere lijst
 * staan. Bij een create die al met zijn verhuizing is samengevoegd, is dat het
 * enige spoor van de oude lijst (volle opslag).
 */
export function pruneQueueForTodoList(
  queue: readonly OutboxEntry[],
  todoListId: string,
  taskIds: readonly string[],
  copiedElsewhere: readonly string[] = [],
): OutboxEntry[] {
  const inOtherCopy = new Set(copiedElsewhere);
  /** Per taak de lijst waar zijn laatste wachtende operatie hem neerzet. */
  const lastList = new Map<string, string>();
  const movedHere = new Set<string>();
  for (const entry of queue) {
    if (entry.type !== "task.create" && entry.type !== "task.update") continue;
    const { id, todoListId: to } = entry.task;
    const from =
      (entry.type === "task.update" ? entry.fromTodoListId : undefined) ??
      lastList.get(id);
    if (
      to === todoListId &&
      (from !== undefined
        ? from !== todoListId
        : entry.type === "task.create" && inOtherCopy.has(id))
    ) {
      movedHere.add(id);
    }
    lastList.set(id, to);
  }
  const gone = new Set(
    taskIds.filter((id) => (lastList.get(id) ?? todoListId) === todoListId),
  );

  const kept = queue.filter((entry) => {
    switch (entry.type) {
      case "todo_list.create":
      case "todo_list.update":
        return entry.todoList.id !== todoListId;
      case "todo_list.delete":
      case "task.reorder":
        return entry.todoListId !== todoListId;
      case "task.create":
        return (
          !gone.has(entry.task.id) ||
          (movedHere.has(entry.task.id) && !mayHaveArrived(entry))
        );
      case "task.update":
        return !gone.has(entry.task.id);
      default:
        return true;
    }
  });
  const deleted = deletedTaskIds(kept);
  return [
    ...kept,
    ...[...gone]
      .filter((id) => movedHere.has(id) && !deleted.has(id))
      .map((taskId) => createOutboxEntry({ type: "task.delete", taskId })),
  ];
}

/**
 * Heeft de server deze operatie geweigerd (nu op rij, of geparkeerd)? Alleen
 * dan vervalt met een lijst de wijziging van een taak die dit tabblad niet kent
 * (LST-0111). Een nooit geweigerde kan van een ander tabblad zijn dat de taak
 * nog verhuist: zonder die wijziging neemt de cascade de taak eerst mee.
 * Niet op `lastError`: dat staat er ook bij een tijdelijke fout.
 */
export function wasRefused(entry: OutboxEntry): boolean {
  return isParked(entry) || (entry.rejections ?? 0) > 0;
}

/**
 * De lijst waarom de server dit nieuwe of verhuisde ding misschien weigerde: hij
 * is er niet. De toegangsregels eisen die lijst en gaan vóór de foreign key, dus
 * de code is `42501`; `23503` alleen als hij net daarna verdween. Geen bewijs:
 * `42501` komt ook bij andere toegangsfouten (zie `reviveLists`).
 */
export function missingListOf(entry: OutboxEntry): string | null {
  if (!wasRefused(entry)) return null;
  if (entry.lastCode !== "42501" && entry.lastCode !== "23503") return null;
  return targetOf(entry)?.listId ?? null;
}

/** Het nieuwe of verhuisde ding (`blockKeys`) en de lijst waar het heen gaat. */
function targetOf(entry: OutboxEntry): { key: string; listId: string } | null {
  if (entry.type === "item.create")
    return { key: `item:${entry.item.id}`, listId: entry.item.listId };
  if (entry.type !== "task.create" && entry.type !== "task.update") return null;
  const { id, todoListId } = entry.task;
  // Alleen een verhuizing: stond de taak al in die lijst, dan is hij mee weg.
  if (entry.type === "task.update" && entry.fromTodoListId === todoListId)
    return null;
  return { key: `task:${id}`, listId: todoListId };
}

/**
 * Mag een latere wijziging van dezelfde taak deze geweigerde vervangen
 * (LST-0114)? Die schrijft de hele rij. Eindigde de laatste poging niet in een
 * weigering, dan is die misschien toch aangekomen en blijft hij staan.
 *
 * Een create alleen als zijn lijst niet bestond (een andere lijst kan dat
 * oplossen) en élke poging geweigerd is (`refusedOnly`). Kan een eerdere zijn
 * aangekomen, dan zegt een weigering daarna niets: de toegangsregel gaat vóór
 * het negeren van een dubbele. Een nieuwe create zou dan genegeerd worden, met
 * de wijziging erin.
 */
function isReplaceable(
  entry: OutboxEntry | null,
): entry is Extract<OutboxEntry, { type: "task.create" | "task.update" }> {
  if (!entry?.rejections || hasSendingMark(entry)) return false;
  if (entry.type === "task.update") return true;
  return (
    entry.type === "task.create" &&
    missingListOf(entry) !== null &&
    entry.refusedOnly === true
  );
}

/**
 * Lijstjes of takenlijsten die elders verwijderd zijn terwijl hier iets nieuws
 * voor ze wacht, komen terug met alleen dat nieuwe (LST-0114, LST-0146; keuze
 * van de gebruiker). `ids`: welke. `queue`: hun creates staan voorop, en wat
 * daarom geweigerd was mag weer weg. Een wijziging van wat al in de lijst stond
 * weigert de server niet, dus die brengt hem niet terug. Kent `local` de lijst
 * niet meer, dan is zijn titel onbekend en blijft alles wachten.
 */
export function reviveLists<T extends { id: string }>(
  queue: readonly OutboxEntry[],
  server: readonly T[],
  local: readonly T[],
  create: (list: T) => OutboxOpPayload,
): { ids: Set<string>; queue: OutboxEntry[] } {
  // Waar gaat wat geweigerd is nu heen? Na het samenvoegen: wat intussen
  // verwijderd of verder verhuisd is, heeft zijn oude lijst niet meer nodig.
  const refused = new Set(
    queue.map((entry) => missingListOf(entry) && targetOf(entry)?.key),
  );
  const missing = new Set(
    compactOutbox(queue).flatMap((entry) => {
      const target = targetOf(entry);
      return target && refused.has(target.key) ? [target.listId] : [];
    }),
  );
  for (const { id } of server) missing.delete(id);
  // Nog niet op de server, maar zijn create wacht al.
  for (const entry of queue) {
    if (entry.type === "list.create") missing.delete(entry.listId);
    if (entry.type === "todo_list.create") missing.delete(entry.todoList.id);
  }
  const lists = local.filter(({ id }) => missing.has(id));
  const ids = new Set(lists.map(({ id }) => id));
  const waiting = queue.map((entry) => {
    const id = missingListOf(entry);
    if (id === null || !ids.has(id)) return entry;
    const again = { ...entry };
    delete again.parkedAt;
    delete again.rejections;
    return again;
  });
  return {
    ids,
    queue: [
      ...lists.map((list) => createOutboxEntry(create(list))),
      ...waiting,
    ],
  };
}

/** De taken waarvoor een `task.delete` wacht. */
export function deletedTaskIds(queue: readonly OutboxEntry[]): Set<string> {
  return new Set(
    queue.flatMap((entry) =>
      entry.type === "task.delete" ? [entry.taskId] : [],
    ),
  );
}

/**
 * Volgende poging voor de backoff: één hoger dan de hoogste `attempts`.
 * Geparkeerde operaties tellen niet mee: die gaan niet automatisch opnieuw.
 */
export function nextRetryAttempt(queue: readonly OutboxEntry[]): number {
  const active = queue.filter((entry) => !isParked(entry));
  return Math.max(0, ...active.map((entry) => entry.attempts)) + 1;
}

/**
 * Na zoveel blijvende weigeringen **op rij** (`rejections`, tijdelijke fouten
 * tellen niet en zetten de telling terug) wordt een operatie geparkeerd (#10,
 * §7.3). Niet meteen bij de eerste weigering: dan kan een toevallige race
 * (bv. met een net verwijderde lijst op een ander apparaat) zich nog oplossen.
 */
export const PARK_AFTER_ATTEMPTS = 3;

/**
 * Weigert de server deze operatie zelf (permanent), of lag het aan de
 * verbinding/de server (tijdelijk)? Alleen een permanente fout mag tot
 * parkeren leiden (#10).
 *
 * - Permanent: Postgres-klassen `22` (ongeldige data), `23` (integriteit, bv.
 *   `23503` FK, `23505` andere constraint), `42` (bv. `42501` RLS) en `P0`
 *   (fout uit een databasefunctie); PostgREST `PGRST1xx`/`PGRST2xx` (het
 *   verzoek klopt niet, 4xx).
 * - Tijdelijk: geen code (netwerk, timeout), PostgREST `PGRST0xx` (geen
 *   verbinding met de database) en `PGRST3xx` (JWT verlopen: na het verversen
 *   van de sessie lukt het weer), en alles wat we niet kennen.
 */
export function isPermanentError(code: string | null | undefined): boolean {
  if (!code) return false;
  // Een operatietype dat deze versie niet kent (`applyToClient`, LST-0039).
  if (code === UNKNOWN_OPERATION_CODE) return true;
  if (code.startsWith("PGRST")) {
    const group = code.charAt(5);
    return group === "1" || group === "2";
  }
  return ["22", "23", "42", "P0"].includes(code.slice(0, 2));
}

/**
 * Sleutels waarop een geparkeerde (of wachtende) operatie de operaties ná hem
 * laat wachten: het item of de lijst die hij schrijft, of de volgorde die hij
 * zet. Een item-operatie blokkeert alleen dat item, niet de hele lijst.
 */
export function blockKeys(entry: OutboxEntry): string[] {
  switch (entry.type) {
    case "item.create":
    case "item.update":
      return [`item:${entry.item.id}`];
    case "item.delete":
      return [`item:${entry.itemId}`];
    case "item.reorder":
      return [`order:${entry.listId}`];
    case "list.reorder":
      return ["order:lists"];
    case "task.create":
    case "task.update":
      return [`task:${entry.task.id}`];
    case "task.delete":
      return [`task:${entry.taskId}`];
    case "task.reorder":
      return [`order:tasks:${entry.todoListId}`];
    case "todo_list.create":
    case "todo_list.update":
      return [`todo:${entry.todoList.id}`];
    case "todo_list.delete":
      return [`todo:${entry.todoListId}`];
    case "todo_list.reorder":
      return ["order:todo_lists"];
    default:
      return [`list:${entry.listId}`];
  }
}

/** Sleutels waarvan deze operatie afhangt (zie `blockKeys`). */
function dependsOn(entry: OutboxEntry): string[] {
  switch (entry.type) {
    case "item.create":
    case "item.update":
      return [`item:${entry.item.id}`, `list:${entry.item.listId}`];
    case "item.delete":
      return [`item:${entry.itemId}`, `list:${entry.listId}`];
    case "item.reorder":
      return [
        `order:${entry.listId}`,
        `list:${entry.listId}`,
        ...entry.itemIds.map((id) => `item:${id}`),
      ];
    case "list.reorder":
      return ["order:lists", ...entry.listIds.map((id) => `list:${id}`)];
    case "task.create":
    case "task.update":
      return [`task:${entry.task.id}`, `todo:${entry.task.todoListId}`];
    case "task.delete":
      return [`task:${entry.taskId}`];
    case "task.reorder":
      return [
        `order:tasks:${entry.todoListId}`,
        `todo:${entry.todoListId}`,
        ...entry.taskIds
          .filter((id) => id !== SENT_PLACE)
          .map((id) => `task:${id}`),
      ];
    case "todo_list.create":
    case "todo_list.update":
      return [`todo:${entry.todoList.id}`];
    case "todo_list.delete":
      // Ook achter een geparkeerde verhuizing van een taak uit deze lijst.
      return [
        `todo:${entry.todoListId}`,
        ...(entry.waitForTaskIds ?? []).map((id) => `task:${id}`),
      ];
    case "todo_list.reorder":
      return [
        "order:todo_lists",
        ...entry.todoListIds.map((id) => `todo:${id}`),
      ];
    default:
      return [`list:${entry.listId}`];
  }
}

/**
 * De operaties uit `pending` die nu verstuurd mogen worden (#10), in
 * FIFO-volgorde. Een operatie die afhangt van een geblokkeerde sleutel (een
 * geparkeerde operatie op hetzelfde item, een geparkeerde lijst-operatie, …)
 * wacht, en laat op haar beurt wat van háár afhangt ook wachten. Wachten is
 * niet opgeslagen: lukt de geparkeerde operatie later, dan gaan ze vanzelf
 * mee. Puur: `blocked` wordt niet gewijzigd.
 */
export function readyEntries(
  pending: readonly OutboxEntry[],
  blocked: ReadonlySet<string>,
): OutboxEntry[] {
  const held = new Set(blocked);
  const ready: OutboxEntry[] = [];
  for (const entry of pending) {
    if (dependsOn(entry).some((key) => held.has(key))) {
      for (const key of blockKeys(entry)) held.add(key);
    } else {
      ready.push(entry);
    }
  }
  return ready;
}

/**
 * De sleutels die een pull moet laten staan (LST-0059): die van de
 * geparkeerde operaties en van alles wat erachter wacht. Voor die sleutels
 * blijft de lokale versie staan tot de operatie lukt; de rest van de server
 * komt gewoon binnen. `null` als er nog een operatie is die verstuurd kan
 * worden (de pull wacht dan op de flush). Een lege wachtrij: geen sleutels.
 */
export function pinnedKeys(queue: readonly OutboxEntry[]): Set<string> | null {
  const parked = queue.filter(isParked);
  const waiting = queue.filter((entry) => !isParked(entry));
  const pinned = new Set(parked.flatMap(blockKeys));
  if (readyEntries(waiting, pinned).length > 0) return null;
  for (const entry of waiting) {
    for (const key of blockKeys(entry)) pinned.add(key);
  }
  return pinned;
}

/**
 * De wachtrij nadat de gebruiker een geparkeerde operatie weggooit (LST-0070).
 * Zonder die operatie zijn haar sleutels niet meer vastgezet (`pinnedKeys`):
 * de volgende volledige sync brengt de versie van de server. Wat mee weggaat:
 *
 * - **create**: alles wat erachter wacht op hetzelfde item, dezelfde taak of
 *   in dezelfde lijst; de server kent het niet en zou het ook weigeren;
 * - **update**: latere updates van hetzelfde, want die schrijven de hele rij en
 *   zouden het weggegooide alsnog versturen. Een latere delete blijft staan;
 * - **delete, reorder, onbekend**: alleen de operatie zelf.
 *
 * Verdwijnt zo de verhuizing van een taak, dan ook de wachtende delete van de
 * takenlijst waar hij op de server nog in staat (`keepTasksOnServer`).
 *
 * Een reorder van andere lijsten of taken die een weggegooid id noemt, blijft
 * staan: de server slaat onbekende ids over. Voegt bewust niets samen
 * (`compactOutbox`): een operatie die nu onderweg is, mag niet veranderen.
 * Puur: de invoer wordt niet gewijzigd.
 */
export function discardEntry(
  queue: readonly OutboxEntry[],
  opId: string,
): OutboxEntry[] {
  return keepTasksOnServer(queue, withoutEntry(queue, opId));
}

/** `discardEntry` zonder de zorg voor taken in een verwijderde takenlijst. */
function withoutEntry(
  queue: readonly OutboxEntry[],
  opId: string,
): OutboxEntry[] {
  const index = queue.findIndex((entry) => entry.opId === opId);
  const gone = queue[index];
  if (!gone) return [...queue];
  const before = queue.slice(0, index);
  const after = queue.slice(index + 1);
  const [key] = blockKeys(gone);
  const isSame = (entry: OutboxEntry): boolean => blockKeys(entry)[0] === key;

  switch (gone.type) {
    case "list.create":
      return [
        ...before,
        ...after.filter(
          (entry) =>
            entry.type === "list.reorder" || !touchesList(entry, gone.listId),
        ),
      ];
    case "todo_list.create":
      return [...before, ...withoutNewTodoList(after, gone.todoList.id)];
    case "item.create":
    case "task.create":
      return [...before, ...after.filter((entry) => !isSame(entry))];
    case "list.update":
    case "item.update":
    case "task.update":
    case "todo_list.update":
      return [
        ...before,
        ...after.filter(
          (entry) => entry.type.endsWith(".delete") || !isSame(entry),
        ),
      ];
    default:
      return [...before, ...after];
  }
}

/**
 * De operaties na een weggegooide `todo_list.create`, zonder die in de lijst.
 * Een nieuwe taak die daarna naar een andere lijst verhuisde, blijft bestaan:
 * de server kent hem nog niet, dus zijn verhuizing wordt de create.
 */
function withoutNewTodoList(
  entries: readonly OutboxEntry[],
  todoListId: string,
): OutboxEntry[] {
  /** De lijst waar elke taak het laatst naartoe ging. */
  const lastList = new Map<string, string>();
  for (const entry of entries) {
    if (entry.type === "task.create" || entry.type === "task.update") {
      lastList.set(entry.task.id, entry.task.todoListId);
    }
  }
  /** Taken die alleen in de weggegooide lijst zijn aangemaakt. */
  const unsent = new Set<string>();
  return entries.flatMap((entry): OutboxEntry[] => {
    switch (entry.type) {
      case "todo_list.create":
      case "todo_list.update":
        return entry.todoList.id === todoListId ? [] : [entry];
      case "todo_list.delete":
      case "task.reorder":
        return entry.todoListId === todoListId ? [] : [entry];
      case "task.create":
        if (entry.task.todoListId !== todoListId) return [entry];
        unsent.add(entry.task.id);
        return [];
      case "task.update":
        if (entry.task.todoListId === todoListId) return [];
        // Verhuisde hij later weer terug, dan gaat hij met de lijst mee.
        if (
          unsent.has(entry.task.id) &&
          lastList.get(entry.task.id) === todoListId
        ) {
          return [];
        }
        return unsent.delete(entry.task.id)
          ? [{ ...entry, type: "task.create" }]
          : [entry];
      case "task.delete":
        return unsent.has(entry.taskId) ? [] : [entry];
      default:
        return [entry];
    }
  });
}

/**
 * Een taak waarvan de verhuizing wegvalt, staat op de server nog in zijn oude
 * takenlijst. Wacht daar een delete op, dan zou de cascade de taak verwijderen;
 * die delete vervalt dus, en de lijst komt met de taak terug (LST-0070, keuze
 * van de eigenaar). Andere deletes blijven staan. Is de oude lijst onbekend (een
 * wachtrij van een oudere versie), dan vervalt elke delete die op de taak
 * wacht: liever een lijst te veel terug dan een taak kwijt.
 */
function keepTasksOnServer(
  before: readonly OutboxEntry[],
  after: readonly OutboxEntry[],
): OutboxEntry[] {
  const kept = new Map(after.map((entry) => [entry.opId, entry]));
  /** Taken die met hun create verdwijnen: de server kent ze niet. */
  const unsent = new Set(
    before.flatMap((entry) =>
      entry.type === "task.create" && !kept.has(entry.opId)
        ? [entry.task.id]
        : [],
    ),
  );
  /** Per taak waarvan een wijziging wegviel: de lijst waar hij nog in staat. */
  const origins = new Map<string, string | undefined>();
  const losesTask = (entry: OutboxEntry): boolean =>
    entry.type === "todo_list.delete" &&
    [...origins].some(([taskId, origin]) =>
      origin === undefined
        ? (entry.waitForTaskIds?.includes(taskId) ?? false)
        : origin === entry.todoListId,
    );

  const out: OutboxEntry[] = [];
  for (const entry of before) {
    const left = kept.get(entry.opId);
    if (entry.type === "task.update" && !unsent.has(entry.task.id)) {
      const { id } = entry.task;
      if (!left) {
        if (!origins.has(id)) origins.set(id, entry.fromTodoListId);
        continue;
      }
      if (origins.has(id)) {
        // Een latere verhuizing blijft: die begint nu bij de oude lijst.
        out.push({ ...entry, fromTodoListId: origins.get(id) });
        origins.delete(id);
        continue;
      }
    }
    if (left && !losesTask(left)) out.push(left);
  }
  return out.filter((entry) => !losesTask(entry));
}

/**
 * Gaan met deze operatie ook latere wijzigingen van hetzelfde item, dezelfde
 * taak of lijst weg (`discardEntry`)? Dan waarschuwt het venster (LST-0070).
 */
export function discardsLater(
  queue: readonly OutboxEntry[],
  opId: string,
): boolean {
  const index = queue.findIndex((entry) => entry.opId === opId);
  const gone = queue[index];
  if (!gone) return false;
  const left = new Set(discardEntry(queue, opId).map((entry) => entry.opId));
  const [key] = blockKeys(gone);
  return queue
    .slice(index + 1)
    .some((entry) => !left.has(entry.opId) && blockKeys(entry)[0] === key);
}

/**
 * De sleutels (`item:<id>`, `list:<id>`, …) van wat alleen op dit apparaat
 * bestond en met het weggooien verdwijnt: een create die niet meer in de
 * wachtrij staat. De server kent het niet, dus het scherm hoeft niet op een
 * pull te wachten (LST-0070).
 */
export function discardedCreations(
  before: readonly OutboxEntry[],
  after: readonly OutboxEntry[],
): Set<string> {
  const created = (queue: readonly OutboxEntry[]): string[] =>
    queue
      .filter((entry) => entry.type.endsWith(".create"))
      .map((entry) => blockKeys(entry)[0]!);
  const left = new Set(created(after));
  return new Set(created(before).filter((key) => !left.has(key)));
}
