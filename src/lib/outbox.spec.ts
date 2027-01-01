import { describe, expect, it } from "vitest";

import {
  CONNECTION_DROPPED,
  DUPLICATE_ERROR,
  NETWORK_ERROR,
  SYNC_GENERIC_ERROR,
} from "./errorMessages";
import { createListItem } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import {
  MAX_BATCH_SIZE,
  UNKNOWN_OPERATION_CODE,
  compactOutbox,
  createOutboxEntry,
  nextBatch,
  nextRetryAttempt,
  pruneQueueForList,
  wasRefused,
} from "./outbox";

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);

describe("createOutboxEntry", () => {
  it("voegt opId, createdAt en een schone poging-status toe", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    const e = createOutboxEntry(
      { type: "list.create", listId: "l1", title: "x" },
      now,
    );
    expect(e).toMatchObject({
      type: "list.create",
      listId: "l1",
      createdAt: now.toISOString(),
      attempts: 0,
      lastError: null,
    });
    expect(e.opId).toBeTruthy();
  });
});

describe("pruneQueueForList", () => {
  it("haalt alle operatietypes van die lijst weg en laat de rest staan", () => {
    const item = createListItem({ listId: "gone", text: "a" });
    const other = createListItem({ listId: "keep", text: "b" });
    const queue = [
      entry({ type: "list.create", listId: "gone", title: "x" }),
      entry({ type: "list.update", listId: "gone", title: "y" }),
      entry({ type: "item.create", item }),
      entry({ type: "item.update", item }),
      entry({ type: "item.delete", itemId: item.id, listId: "gone" }),
      entry({ type: "item.reorder", listId: "gone", itemIds: [item.id] }),
      entry({ type: "list.reorder", listIds: ["keep", "gone"] }),
      entry({ type: "list.create", listId: "keep", title: "k" }),
      entry({ type: "item.create", item: other }),
    ];
    const pruned = pruneQueueForList(queue, "gone");
    expect(pruned.map((e) => e.type)).toEqual(["list.create", "item.create"]);
    expect(queue).toHaveLength(9);
  });

  it("haalt alleen de lijst zelf uit een wachtende volgorde (LST-0097)", () => {
    const order = {
      ...entry({ type: "list.reorder", listIds: ["c", "gone", "a"] }),
      attempts: 3,
      rejections: 3,
      parkedAt: "2026-12-31T09:00:00.000Z",
    };
    expect(pruneQueueForList([order], "gone")).toEqual([
      { ...order, listIds: ["c", "a"] },
    ]);
    expect(order).toMatchObject({ listIds: ["c", "gone", "a"] });
    expect(pruneQueueForList([order], "elders")).toEqual([order]);
  });

  it.each([[["gone"]], [["gone", "a"]]])(
    "een volgorde van %j vervalt: er blijft niets te ordenen",
    (listIds) => {
      const order = entry({ type: "list.reorder", listIds });
      expect(pruneQueueForList([order], "gone")).toEqual([]);
    },
  );
});

describe("wasRefused (LST-0111)", () => {
  const entry = createOutboxEntry({ type: "list.delete", listId: "A" });

  it.each<[string, Partial<OutboxEntry>, boolean]>([
    ["nooit geprobeerd", {}, false],
    ["wordt verstuurd", { attempts: 0, lastError: "" }, false],
    [
      "tijdelijke fout, ook na een eerdere weigering",
      { attempts: 2, lastError: "x", rejections: 0 },
      false,
    ],
    ["één keer geweigerd", { attempts: 1, rejections: 1 }, true],
    [
      "geparkeerd, daarna een tijdelijke fout",
      { attempts: 4, rejections: 0, parkedAt: "2026-12-31T10:00:00.000Z" },
      true,
    ],
  ])("%s", (_, state, expected) => {
    expect(wasRefused({ ...entry, ...state } as OutboxEntry)).toBe(expected);
  });
});

describe("nextRetryAttempt", () => {
  it("is de hoogste attempts + 1 (1 bij een lege wachtrij)", () => {
    expect(nextRetryAttempt([])).toBe(1);
    const a = { ...entry({ type: "list.delete", listId: "a" }), attempts: 2 };
    const b = { ...entry({ type: "list.delete", listId: "b" }), attempts: 4 };
    expect(nextRetryAttempt([a, b])).toBe(5);
  });
});

describe("compactOutbox — wachtende operaties samenvoegen (AGENTS.md §7.3)", () => {
  const item = createListItem({ listId: "L1", text: "melk" });
  const types = (q: OutboxEntry[]): string[] => q.map((e) => e.type);
  const failed = (e: OutboxEntry): OutboxEntry => ({
    ...e,
    attempts: 1,
    lastError: "Synchronisatie mislukt. Probeer het opnieuw.",
  });

  it("create + updates → één create met de eindstand", () => {
    const queue = [
      entry({ type: "item.create", item }),
      entry({ type: "item.update", item: { ...item, done: true } }),
      entry({
        type: "item.update",
        item: { ...item, done: true, text: "havermelk" },
      }),
    ];
    const out = compactOutbox(queue);
    expect(types(out)).toEqual(["item.create"]);
    expect(out[0]).toMatchObject({ item: { text: "havermelk", done: true } });
    expect(queue).toHaveLength(3); // puur
  });

  it("meerdere updates van een bestaand item → alleen de laatste", () => {
    const out = compactOutbox([
      entry({ type: "item.update", item: { ...item, text: "a" } }),
      entry({ type: "item.update", item: { ...item, text: "b" } }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ item: { text: "b" } });
  });

  it("create + delete (nooit verstuurd) → beide weg, met de updates ertussen", () => {
    const out = compactOutbox([
      entry({ type: "item.create", item }),
      entry({ type: "item.update", item: { ...item, done: true } }),
      entry({ type: "item.delete", itemId: item.id, listId: "L1" }),
    ]);
    expect(out).toEqual([]);
  });

  it("delete van een bestaand item blijft staan; een update ervoor vervalt", () => {
    const out = compactOutbox([
      entry({ type: "item.update", item }),
      entry({ type: "item.delete", itemId: item.id, listId: "L1" }),
    ]);
    expect(types(out)).toEqual(["item.delete"]);
  });

  it("list.create + hernoemen → één create met de laatste titel; updates ontdubbeld", () => {
    const out = compactOutbox([
      entry({ type: "list.create", listId: "L1", title: "a" }),
      entry({ type: "list.update", listId: "L1", title: "b" }),
      entry({ type: "list.update", listId: "L2", title: "x" }),
      entry({ type: "list.update", listId: "L2", title: "y" }),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ type: "list.create", title: "b" });
    expect(out[1]).toMatchObject({
      type: "list.update",
      listId: "L2",
      title: "y",
    });
  });

  it("reorders → alleen de laatste per lijst, ná de creates die hij noemt", () => {
    const second = createListItem({ listId: "L1", text: "brood" });
    const out = compactOutbox([
      entry({ type: "item.create", item }),
      entry({ type: "item.reorder", listId: "L1", itemIds: [item.id] }),
      entry({ type: "item.reorder", listId: "L2", itemIds: ["z"] }),
      entry({ type: "item.create", item: second }),
      entry({
        type: "item.reorder",
        listId: "L1",
        itemIds: [second.id, item.id],
      }),
      entry({ type: "list.reorder", listIds: ["L1", "L2"] }),
      entry({ type: "list.reorder", listIds: ["L2", "L1"] }),
    ]);
    expect(types(out)).toEqual([
      "item.create",
      "item.reorder", // L2
      "item.create",
      "item.reorder", // L1, de laatste
      "list.reorder",
    ]);
    expect(out[3]).toMatchObject({
      listId: "L1",
      itemIds: [second.id, item.id],
    });
    expect(out[4]).toMatchObject({ listIds: ["L2", "L1"] });
  });

  it("raakt gefaalde operaties niet aan en vouwt er niets in", () => {
    const create = failed(entry({ type: "item.create", item }));
    const update = entry({
      type: "item.update",
      item: { ...item, done: true },
    });
    const del = entry({ type: "item.delete", itemId: item.id, listId: "L1" });
    expect(compactOutbox([create, update])).toEqual([create, update]);
    // De create kan na een timeout tóch op de server staan: de delete blijft,
    // en vervangt hem (LST-0129).
    expect(compactOutbox([create, update, del])).toEqual([del]);
  });

  it("is idempotent", () => {
    const queue = [
      entry({ type: "item.create", item }),
      entry({ type: "item.update", item: { ...item, done: true } }),
      entry({ type: "item.reorder", listId: "L1", itemIds: [item.id] }),
    ];
    const once = compactOutbox(queue);
    expect(compactOutbox(once)).toEqual(once);
  });
});

describe("nextBatch — gebundelde requests (AGENTS.md §7.3)", () => {
  const create = (text: string): OutboxEntry =>
    entry({
      type: "item.create",
      item: createListItem({ listId: "L1", text }),
    });
  const del = (listId: string): OutboxEntry =>
    entry({
      type: "item.delete",
      itemId: createListItem({ listId, text: "x" }).id,
      listId,
    });
  const withError = (
    e: OutboxEntry,
    lastError: string,
    lastCode: string | null,
  ): OutboxEntry => ({
    ...e,
    attempts: 1,
    lastError,
    lastCode,
  });

  it("opeenvolgende creates samen; stopt bij een ander type", () => {
    const queue = [
      create("a"),
      create("b"),
      create("c"),
      del("L1"),
      create("d"),
    ];
    expect(nextBatch(queue)).toHaveLength(3);
  });

  it("deletes alleen samen binnen dezelfde lijst", () => {
    expect(nextBatch([del("L1"), del("L1"), del("L2")])).toHaveLength(2);
  });

  it("andere operaties gaan alleen", () => {
    const update = entry({
      type: "list.update",
      listId: "L1",
      title: "x",
    });
    expect(nextBatch([update, update])).toEqual([update]);
    expect(nextBatch([])).toEqual([]);
  });

  it("door de server geweigerd → alleen; na een netwerkfout → weer bundelbaar", () => {
    const rejected = withError(create("dubbel"), DUPLICATE_ERROR, "23505");
    expect(nextBatch([rejected, create("b")])).toEqual([rejected]);
    expect(nextBatch([create("a"), rejected])).toHaveLength(1);

    const offline = withError(create("a"), NETWORK_ERROR, null);
    const timedOut = withError(create("b"), CONNECTION_DROPPED, null);
    expect(nextBatch([offline, timedOut, create("c")])).toHaveLength(3);
  });

  // S3: de code beslist, niet de opgeslagen tekst. Een verlopen JWT
  // (PGRST3xx) is tijdelijk, en een andere tekst verandert niets.
  it("bundelbaar volgt de foutcode, niet de tekst (LST-0058)", () => {
    const jwt = withError(create("a"), SYNC_GENERIC_ERROR, "PGRST301");
    expect(nextBatch([jwt, create("b")])).toHaveLength(2);

    const reworded = withError(create("a"), "Een andere tekst.", "42501");
    expect(nextBatch([reworded, create("b")])).toEqual([reworded]);

    const unknownOp = withError(create("a"), "x", UNKNOWN_OPERATION_CODE);
    expect(nextBatch([unknownOp, create("b")])).toEqual([unknownOp]);
  });

  it(`hooguit ${MAX_BATCH_SIZE} per bundel`, () => {
    const many = Array.from({ length: MAX_BATCH_SIZE + 5 }, (_, i) =>
      create(String(i)),
    );
    expect(nextBatch(many)).toHaveLength(MAX_BATCH_SIZE);
  });
});
