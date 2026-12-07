import { afterEach, describe, expect, it, vi } from "vitest";

import {
  SUPPRESS_CLICK_MS,
  targetAtPointInDocument,
  useDragMove,
  type DropTarget,
} from "./useDragMove";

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
});
