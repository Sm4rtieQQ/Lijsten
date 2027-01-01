import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AUTO_SCROLL_EDGE,
  AUTO_SCROLL_SPEED,
  SUPPRESS_CLICK_MS,
  targetAtPointInDocument,
  useDragMove,
  type DropTarget,
} from "./useDragMove";
import { hideStorageFull, storageFullVisible } from "./useStorageNotice";
import { StorageFullError } from "../lib/storage";

/** jsdom kent geen `PointerEvent`; een MouseEvent met `pointerId` volstaat. */
function pointer(type: string, x: number, y: number): PointerEvent {
  const event = new MouseEvent(type, {
    clientX: x,
    clientY: y,
    button: 0,
    cancelable: true,
  });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event as PointerEvent;
}

const row = {
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 200 }),
} as unknown as HTMLElement;

describe("targetAtPointInDocument", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("geeft de zone en de rij onder het punt; zonder rij alleen de zone", () => {
    document.body.innerHTML = `
      <div data-drop-zone="unassigned">
        <p id="empty">Alles is ingepland.</p>
        <ul><li data-drag-id="t1"><span id="name">Taak</span></li></ul>
      </div>
      <button data-drop-zone="next" id="arrow"><svg id="icon"></svg></button>
      <p id="outside">los</p>`;
    const at = (id: string): DropTarget | null => {
      document.elementFromPoint = () => document.getElementById(id);
      return targetAtPointInDocument(0, 0);
    };
    expect(at("name")).toEqual({ zone: "unassigned", overId: "t1" });
    expect(at("empty")).toEqual({ zone: "unassigned", overId: null });
    expect(at("icon")).toEqual({ zone: "next", overId: null });
    expect(at("outside")).toBeNull();
  });
});

describe("useDragMove (LST-0043, §8.15)", () => {
  let dispose: (() => void) | undefined;
  afterEach(async () => {
    dispose?.();
    await new Promise((resolve) => setTimeout(resolve, SUPPRESS_CLICK_MS + 10));
  });

  function setup(
    hit: DropTarget | null,
    accepts: (from: string, target: DropTarget) => boolean = () => true,
  ) {
    const onDrop = vi.fn();
    let current = hit;
    const drag = useDragMove({
      accepts,
      onDrop,
      targetAt: () => current,
    });
    dispose = drag.dispose;
    return {
      drag,
      onDrop,
      hover: (next: DropTarget | null) => {
        current = next;
        window.dispatchEvent(pointer("pointermove", 0, 120));
      },
    };
  }

  it("een drop op een andere zone geeft die zone en rij aan onDrop", () => {
    const { drag, onDrop } = setup({ zone: "unassigned", overId: "u1" });
    drag.onHandlePointerDown("d1", pointer("pointerdown", 0, 0), row);
    window.dispatchEvent(pointer("pointermove", 0, 100));
    expect(drag.target.value).toEqual({ zone: "unassigned", overId: "u1" });
    window.dispatchEvent(pointer("pointerup", 0, 100));
    expect(onDrop).toHaveBeenCalledWith("d1", {
      zone: "unassigned",
      overId: "u1",
    });
  });

  it("een zone zonder rij (bv. een pijl) is ook een doel", () => {
    const { drag, onDrop } = setup({ zone: "prev", overId: null });
    drag.onHandlePointerDown("d1", pointer("pointerdown", 0, 0), row);
    window.dispatchEvent(pointer("pointermove", 0, 100));
    window.dispatchEvent(pointer("pointerup", 0, 100));
    expect(onDrop).toHaveBeenCalledWith("d1", { zone: "prev", overId: null });
  });

  it("een geweigerd doel of de eigen rij telt niet", () => {
    const accepts = vi.fn(
      (_from: string, target: DropTarget) => target.zone !== "prev",
    );
    const { drag, onDrop, hover } = setup(
      { zone: "prev", overId: null },
      accepts,
    );
    drag.onHandlePointerDown("d1", pointer("pointerdown", 0, 0), row);
    window.dispatchEvent(pointer("pointermove", 0, 100));
    expect(drag.target.value).toBeNull();
    hover({ zone: "day", overId: "d1" });
    expect(drag.target.value).toBeNull();
    window.dispatchEvent(pointer("pointerup", 0, 100));
    expect(onDrop).not.toHaveBeenCalled();
  });

  it("afgebroken (ESC) of losgelaten na een afbreking: geen drop", () => {
    const { drag, onDrop } = setup({ zone: "next", overId: null });
    drag.onHandlePointerDown("d1", pointer("pointerdown", 0, 0), row);
    window.dispatchEvent(pointer("pointermove", 0, 100));
    expect(drag.target.value).not.toBeNull();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(drag.draggingId.value).toBeNull();
    expect(drag.target.value).toBeNull();
    window.dispatchEvent(pointer("pointerup", 0, 100));
    expect(onDrop).not.toHaveBeenCalled();
  });

  describe("de drop mislukt (LST-0071)", () => {
    /** Fouten uit een listener op `window` komen als `error`-event naar buiten. */
    function dropFailing(error: unknown): unknown[] {
      const outside: unknown[] = [];
      const onError = (event: ErrorEvent): void => {
        event.preventDefault();
        outside.push(event.error);
      };
      window.addEventListener("error", onError);
      const { drag, onDrop } = setup({ zone: "day", overId: "b" });
      onDrop.mockImplementation(() => {
        throw error;
      });
      drag.onHandlePointerDown("a", pointer("pointerdown", 0, 0), row);
      window.dispatchEvent(pointer("pointermove", 0, 20));
      window.dispatchEvent(pointer("pointerup", 0, 20));
      window.removeEventListener("error", onError);
      return outside;
    }
    afterEach(hideStorageFull);

    it("volle opslag: de rode balk, geen fout naar buiten", () => {
      expect(dropFailing(new StorageFullError(null))).toEqual([]);
      expect(storageFullVisible.value).toBe(true);
    });

    it("een andere fout komt ongewijzigd naar buiten, zonder balk", () => {
      const other = new Error("kapot");
      expect(dropFailing(other)).toEqual([other]);
      expect(storageFullVisible.value).toBe(false);
    });
  });
});

describe("useDragMove — automatisch scrollen aan de schermrand", () => {
  let frames: FrameRequestCallback[];
  let scrollBy: ReturnType<typeof vi.fn>;
  let dispose: (() => void) | undefined;

  /** Eén animatieframe uitvoeren (de stap plant zelf de volgende in). */
  const runFrame = (): void => {
    const next = frames.shift();
    next?.(0);
  };

  beforeEach(() => {
    frames = [];
    scrollBy = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {
      frames = [];
    });
    window.scrollBy = scrollBy as unknown as typeof window.scrollBy;
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: 700,
    });
  });

  afterEach(async () => {
    dispose?.();
    vi.unstubAllGlobals();
    await new Promise((resolve) => setTimeout(resolve, SUPPRESS_CLICK_MS + 10));
  });

  function dragTo(y: number) {
    const drag = useDragMove({
      accepts: () => true,
      onDrop: vi.fn(),
      targetAt: () => null,
    });
    dispose = drag.dispose;
    // Starten in het midden, dan naar `y` slepen (pas na 4 px is het een sleep).
    drag.onHandlePointerDown("d1", pointer("pointerdown", 0, 350), row);
    window.dispatchEvent(pointer("pointermove", 0, y));
    return drag;
  }

  it("scrolt omhoog zolang de vinger binnen de bovenrand staat, ook zonder te bewegen", () => {
    dragTo(AUTO_SCROLL_EDGE - 10);

    runFrame();
    runFrame();

    expect(scrollBy).toHaveBeenCalledTimes(2);
    expect(scrollBy).toHaveBeenCalledWith(0, -AUTO_SCROLL_SPEED);
  });

  it("scrolt omlaag binnen de onderrand", () => {
    dragTo(700 - AUTO_SCROLL_EDGE + 10);

    runFrame();

    expect(scrollBy).toHaveBeenCalledWith(0, AUTO_SCROLL_SPEED);
  });

  it("scrolt niet in het midden van het scherm", () => {
    dragTo(360);

    runFrame();
    runFrame();

    expect(scrollBy).not.toHaveBeenCalled();
  });

  it("stopt na het loslaten of afbreken: geen frame meer, geen scroll", () => {
    const drag = dragTo(5);
    runFrame();
    expect(scrollBy).toHaveBeenCalledTimes(1);

    drag.cancel();
    runFrame();

    expect(frames).toEqual([]);
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });
});
