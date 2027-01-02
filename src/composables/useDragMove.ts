import { computed, ref } from "vue";

import { rowInGap, type RowBox } from "../lib/rowInGap";
import { storageWasFull } from "../lib/storage";
import { showStorageFull } from "./useStorageNotice";

/** Pas slepen na zoveel px beweging (een tik op het handvat is geen sleep). */
export const DRAG_START_DISTANCE = 4;
/** Binnen deze afstand van de schermrand scrolt de pagina mee. */
export const AUTO_SCROLL_EDGE = 56;
/** Px per frame bij automatisch scrollen. */
export const AUTO_SCROLL_SPEED = 12;
/** Zo lang na een sleep wordt de eerstvolgende klik ingeslikt (ms). */
export const SUPPRESS_CLICK_MS = 100;

/** Plek en breedte van de zwevende kopie (`position: fixed`). */
export interface DragGhost {
  left: number;
  top: number;
  width: number;
}

/**
 * Waar een sleep boven hangt: een zone (`data-drop-zone`, bv. `day`,
 * `unassigned`, `prev`) en eventueel een rij erin (`data-drag-id`). Zonder
 * rij betekent het: achteraan in de zone. Zonder zone-attribuut is `zone` `""`.
 */
export interface DropTarget {
  zone: string;
  overId: string | null;
}

const ZONE = "[data-drop-zone]";
const ROW = "[data-drag-id]";

/** De rijen in `element` die op het scherm staan, in de getoonde volgorde. */
function rowsIn(element: Element): RowBox[] {
  return [...element.querySelectorAll(ROW)].flatMap((row) => {
    const { left, top, right, bottom } = row.getBoundingClientRect();
    return right > left
      ? [{ id: row.getAttribute("data-drag-id")!, left, top, right, bottom }]
      : [];
  });
}

/** Het doel bij dit element: zijn zone, en de rij eronder of de rij bij het gat. */
function targetInZone(
  element: Element,
  fromId: string,
  x: number,
  y: number,
): DropTarget | null {
  const zone = element.closest(ZONE);
  const row = element.closest(ROW);
  if (!zone && !row) return null;
  const name = zone?.getAttribute("data-drop-zone") ?? "";
  if (row) return { zone: name, overId: row.getAttribute("data-drag-id") };
  const rows = rowsIn(zone!);
  const above = rows[0] && y < rows[0].top ? rows[0].id : null;
  return { zone: name, overId: above ?? rowInGap(rows, fromId, x, y) };
}

/**
 * Zone en rij bij een schermpunt; de kopie zelf telt niet mee (geen
 * `data-drag-id`, `pointer-events: none`). Geen dode ruimte (LST-0153):
 *
 * - tussen twee rijen kiest `rowInGap` een van de buren;
 * - boven de eerste rij is de eerste plek, onder de laatste rij de laatste (in
 *   een zone: achteraan, zonder rij);
 * - naast een blok, in de paginamarge, telt alleen de hoogte. Het handvat
 *   loopt tot de schermrand (LST-0152), dus daar hangt de vinger vaak.
 */
export function targetAtPointInDocument(
  x: number,
  y: number,
  fromId: string,
): DropTarget | null {
  if (typeof document.elementFromPoint !== "function") return null;
  const element = document.elementFromPoint(x, y);
  if (!element) return null;
  const hit = targetInZone(element, fromId, x, y);
  if (hit) return hit;

  const from = [...document.querySelectorAll(ROW)].find(
    (row) => row.getAttribute("data-drag-id") === fromId,
  );
  if (!from?.parentElement) return null;
  if (!from.closest(ZONE)) {
    const rows = rowsIn(from.parentElement);
    const end = rows.length && y < rows[0]!.top ? rows[0] : rows.at(-1);
    const overId = rowInGap(rows, fromId, x, y) ?? end?.id;
    return overId ? { zone: "", overId } : null;
  }
  const { left, right } = from.getBoundingClientRect();
  if (x >= left && x <= right) return null;
  const middle = (left + right) / 2;
  const beside = document.elementFromPoint(middle, y);
  return beside && targetInZone(beside, fromId, middle, y);
}

interface Pending {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  width: number;
}

interface DragMoveOptions {
  /** Mag `fromId` hier landen? Een geweigerd doel telt als geen doel. */
  accepts: (fromId: string, target: DropTarget) => boolean;
  /** Een geslaagde drop op een geaccepteerd doel (één keer per sleep). */
  onDrop: (fromId: string, target: DropTarget) => void;
  /** Alleen voor tests: wat ligt er onder dit punt. */
  targetAt?: (x: number, y: number, fromId: string) => DropTarget | null;
}

/**
 * Slepen met pointer-events (muis én touch) naar zones: rijen herschikken,
 * naar een ander blok of op een knop laten vallen (LST-0043, AGENTS.md
 * §8.15). Een zwevende kopie volgt de vinger/muis.
 *
 * Het handvat roept `onHandlePointerDown` aan; de rest (bewegen, loslaten,
 * ESC, `pointercancel`, automatisch scrollen) luistert tijdelijk op `window`
 * en ruimt zichzelf op. `dispose()` in `onBeforeUnmount` van de component.
 *
 * Boven de eigen rij hangen is geen doel: dan verandert er niets.
 */
export function useDragMove(options: DragMoveOptions) {
  const targetAt = options.targetAt ?? targetAtPointInDocument;

  /** De rij die gesleept wordt (blijft als placeholder staan). */
  const draggingId = ref<string | null>(null);
  /** Het geaccepteerde doel waar hij nu boven hangt. */
  const target = ref<DropTarget | null>(null);
  const overId = computed(() => target.value?.overId ?? null);
  const ghost = ref<DragGhost | null>(null);
  /** De `style` van de zwevende kopie (§9: inline alleen voor runtime-waarden). */
  const ghostStyle = computed(() =>
    ghost.value
      ? {
          left: `${ghost.value.left}px`,
          top: `${ghost.value.top}px`,
          width: `${ghost.value.width}px`,
        }
      : {},
  );

  let pending: Pending | null = null;
  let lastX = 0;
  let lastY = 0;
  let scrollFrame: number | null = null;

  function onHandlePointerDown(
    id: string,
    event: PointerEvent,
    row: HTMLElement | null,
  ): void {
    if (event.button !== 0 || pending || !row) return;
    // Geen tekstselectie, geen native drag, geen compatibele muis-events.
    event.preventDefault();
    const rect = row.getBoundingClientRect();
    pending = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
    };
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKeydown);
  }

  function onPointerMove(event: PointerEvent): void {
    if (!pending || event.pointerId !== pending.pointerId) return;
    lastX = event.clientX;
    lastY = event.clientY;
    if (!draggingId.value) {
      const moved = Math.hypot(lastX - pending.startX, lastY - pending.startY);
      if (moved < DRAG_START_DISTANCE) return;
      draggingId.value = pending.id;
      startAutoScroll();
    }
    event.preventDefault();
    updatePosition();
  }

  function updatePosition(): void {
    if (!pending) return;
    ghost.value = {
      left: lastX - pending.offsetX,
      top: lastY - pending.offsetY,
      width: pending.width,
    };
    const hit = targetAt(lastX, lastY, pending.id);
    const valid =
      hit && hit.overId !== pending.id && options.accepts(pending.id, hit)
        ? hit
        : null;
    // Alleen een nieuw object als het doel echt verandert (minder renders).
    const current = target.value;
    if (current?.zone !== valid?.zone || current?.overId !== valid?.overId) {
      target.value = valid;
    }
  }

  function onPointerUp(event: PointerEvent): void {
    if (!pending || event.pointerId !== pending.pointerId) return;
    const from = draggingId.value;
    const to = target.value;
    finish();
    if (!from) return; // alleen getikt, niet gesleept
    suppressNextClick();
    // Dit is een listener op `window`, buiten Vue: `onErrorCaptured` in
    // `App.vue` ziet een fout hier niet (LST-0071).
    if (to && storageWasFull(() => options.onDrop(from, to))) {
      showStorageFull();
    }
  }

  /**
   * Na een echte sleep vuurt de browser nog een `click` af; losgelaten boven
   * dezelfde kaart zou die de lijst openen. Die ene klik wordt ingeslikt.
   */
  function suppressNextClick(): void {
    const swallow = (event: Event): void => {
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(
      () => window.removeEventListener("click", swallow, { capture: true }),
      SUPPRESS_CLICK_MS,
    );
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") cancel();
  }

  /** Afbreken zonder wijziging (ESC, `pointercancel`, unmount). */
  function cancel(): void {
    finish();
  }

  function finish(): void {
    pending = null;
    draggingId.value = null;
    target.value = null;
    ghost.value = null;
    stopAutoScroll();
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", onKeydown);
  }

  // Bij de rand van het scherm meescrollen, ook als de vinger stil staat.
  function startAutoScroll(): void {
    if (typeof requestAnimationFrame !== "function") return;
    const step = (): void => {
      if (!draggingId.value) return;
      const height = window.innerHeight;
      let delta = 0;
      if (lastY < AUTO_SCROLL_EDGE) delta = -AUTO_SCROLL_SPEED;
      else if (lastY > height - AUTO_SCROLL_EDGE) delta = AUTO_SCROLL_SPEED;
      if (delta !== 0) {
        window.scrollBy(0, delta);
        updatePosition();
      }
      scrollFrame = requestAnimationFrame(step);
    };
    scrollFrame = requestAnimationFrame(step);
  }

  function stopAutoScroll(): void {
    if (scrollFrame !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(scrollFrame);
    }
    scrollFrame = null;
  }

  return {
    draggingId,
    target,
    overId,
    ghost,
    ghostStyle,
    onHandlePointerDown,
    cancel,
    dispose: cancel,
  };
}
