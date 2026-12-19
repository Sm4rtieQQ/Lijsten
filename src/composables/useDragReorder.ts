import { ref } from "vue";

import { moveId } from "../lib/utils";
import { targetAtPointInDocument, useDragMove } from "./useDragMove";

export {
  AUTO_SCROLL_EDGE,
  AUTO_SCROLL_SPEED,
  DRAG_START_DISTANCE,
  SUPPRESS_CLICK_MS,
  type DragGhost,
} from "./useDragMove";

/** Waar de gesleepte rij landt ten opzichte van de rij eronder. */
export type DropSide = "before" | "after";

/**
 * Waar de oranje lijn hoort: `moveId` zet de rij op de plek van het doel, dus
 * naar beneden slepen landt ná het doel en naar boven ervóór.
 */
export function dropSide(
  ids: readonly string[],
  fromId: string,
  overId: string,
): DropSide {
  return ids.indexOf(fromId) < ids.indexOf(overId) ? "after" : "before";
}

interface DragReorderOptions {
  /** De huidige volgorde van de ids. */
  ids: () => string[];
  /** Nieuwe volgorde na een geslaagde drop (één keer per sleep). */
  onReorder: (ids: string[]) => void;
  /** Alleen voor tests: welke rij ligt onder dit punt. */
  idAtPoint?: (x: number, y: number) => string | null;
}

/**
 * Herschikken binnen één container (lijsten, takenlijsten, items; AGENTS.md
 * §8.15): `useDragMove` met alleen rijen als doel en `moveId` bij loslaten.
 */
export function useDragReorder(options: DragReorderOptions) {
  const targetAt = options.idAtPoint
    ? (x: number, y: number) => {
        const id = options.idAtPoint!(x, y);
        return id ? { zone: "", overId: id } : null;
      }
    : targetAtPointInDocument;

  const side = ref<DropSide>("before");
  const drag = useDragMove({
    targetAt,
    accepts: (fromId, target) => {
      if (target.overId === null) return false;
      side.value = dropSide(options.ids(), fromId, target.overId);
      return true;
    },
    onDrop: (fromId, target) => {
      const next = moveId(options.ids(), fromId, target.overId!);
      if (next) options.onReorder(next);
    },
  });

  return {
    draggingId: drag.draggingId,
    overId: drag.overId,
    side,
    ghost: drag.ghost,
    ghostStyle: drag.ghostStyle,
    onHandlePointerDown: drag.onHandlePointerDown,
    cancel: drag.cancel,
    dispose: drag.dispose,
  };
}
