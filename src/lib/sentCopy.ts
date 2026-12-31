import type { OutboxEntry, QueueKind } from "../types/sync";
import { replayLists, replayTasks, replayTodoLists } from "./replayQueue";
import {
  loadLists,
  loadTasks,
  loadTodoLists,
  saveLists,
  saveTasks,
  saveTodoLists,
  storageWasFull,
  type StorageBackend,
} from "./storage";
import { inTaskWindow } from "./taskWindow";

/**
 * Wat de wachtrij verlaat, moet in de lokale kopie staan (LST-0096, §7.3). Was
 * de opslag vol toen de wijziging gemaakt werd, dan staat ze alleen in de
 * wachtrij. Verdwijnt ze daar, dan weet het apparaat na een herstart van niets
 * en schrijft de volgende wijziging de oude rij over de verstuurde heen.
 */
interface Leaving {
  /** De wachtrij met de vertrekkende operaties er nog in, op hun plek. */
  before: readonly OutboxEntry[];
  /** Alleen de vertrekkende: verstuurd, of weggevallen bij het samenvoegen. */
  leaving: readonly OutboxEntry[];
  /** De wachtrij zonder die operaties, zoals hij nu is opgeslagen. */
  after: readonly OutboxEntry[];
}

/** Eén kopie die achterloopt, met de twee standen die bewaard kunnen worden. */
interface Behind {
  /** Alles erin: het vertrekkende en wat nog wacht. */
  saveAll: () => void;
  /** Alleen het vertrekkende; wat wacht, legt de volgende start eroverheen. */
  saveLeaving: () => void;
}

type FindBehind = (
  userId: string,
  queues: Leaving,
  backend: StorageBackend,
) => Behind | null;

function copy<T>(
  load: (userId: string, backend: StorageBackend) => T[] | null,
  save: (userId: string, rows: T[], backend: StorageBackend) => void,
  replay: (rows: readonly T[], queue: readonly OutboxEntry[]) => T[],
): FindBehind {
  return (userId, { before, leaving, after }, backend) => {
    const stored = load(userId, backend);
    // Geen kopie (nooit bewaard, of gewist): er ook geen maken. Een halve kopie
    // zou tellen als alles wat er is.
    if (!stored) return null;
    // Wat een herstart nu toont, tegen wat hij hoort te tonen. Zo telt een
    // kopie die al verder is (de volgende wijziging wacht nog) niet als achter.
    const withLeaving = replay(stored, leaving);
    const shown = JSON.stringify(replay(stored, after));
    if (JSON.stringify(replay(withLeaving, after)) === shown) return null;
    return {
      saveAll: () => save(userId, replay(stored, before), backend),
      saveLeaving: () => save(userId, withLeaving, backend),
    };
  };
}

const COPIES: Record<QueueKind, FindBehind[]> = {
  lists: [copy(loadLists, saveLists, replayLists)],
  tasks: [
    copy(loadTodoLists, saveTodoLists, replayTodoLists),
    copy(loadTasks, saveTasks, (rows, queue) =>
      replayTasks(rows, queue, inTaskWindow),
    ),
  ],
};

/** Staat wat vertrekt al in elke kopie? Zonder kopie valt er niets bij te werken. */
export function isInCopy(
  userId: string,
  kind: QueueKind,
  queues: Leaving,
  backend: StorageBackend,
): boolean {
  return COPIES[kind].every((find) => find(userId, queues, backend) === null);
}

/**
 * Zet operaties die de wachtrij verlaten alsnog in de kopie, als die
 * achterloopt. Roep dit aan ná het opslaan van de kortere wachtrij: die maakt
 * de ruimte vrij. Past de volledige stand niet, dan krijgen alle kopieën
 * alleen het vertrekkende, zodat wat nog wacht die ruimte niet inneemt. Past
 * ook dat niet, dan blijft de oude kopie staan. Een volle opslag houdt het
 * versturen nooit tegen. Geeft `true` als het vertrekkende nu in elke kopie
 * staat (of er geen kopie is).
 */
export function keepInCopy(
  userId: string,
  kind: QueueKind,
  queues: Leaving,
  backend: StorageBackend,
): boolean {
  if (queues.leaving.length === 0) return true;
  const behind = COPIES[kind].flatMap(
    (find) => find(userId, queues, backend) ?? [],
  );
  if (!storageWasFull(() => behind.forEach((c) => c.saveAll()))) return true;
  // Eerst allemaal proberen: `every` op zich zou na de eerste volle stoppen.
  const full = behind.map(({ saveLeaving }) => storageWasFull(saveLeaving));
  return !full.includes(true);
}
