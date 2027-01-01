import { describe, expect, it } from "vitest";

import {
  pullListsFromServer,
  pullTasksForDay,
  pullTasksFromServer,
  pullTodoListsFromServer,
} from "./sync";
import {
  fakeSupabase,
  type FakeRequest,
  type FakeSupabaseOptions,
} from "./testing/fakeSupabase";

/**
 * De server geeft per request een begrensd aantal rijen en zegt er niets van
 * (LST-0078). Elke pull haalt dan toch alles op, of geeft een fout; nooit een
 * afgekapt antwoord dat compleet lijkt.
 */

const USER = "00000000-0000-4000-8000-0000000000e1";
const TODAY = "2026-12-07";
const OLD_DAY = "2026-08-01";
const LIMIT = 3;
const AT = "2026-12-01T00:00:00.000Z";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ids = (count: number) =>
  Array.from({ length: count }, (_, i) => id(i + 1));

/** Posities lopen tegen de id's in: op `id` ophalen is niet de eindvolgorde. */
const taskRow = (n: number, patch: Record<string, unknown> = {}) => ({
  id: id(n),
  owner_id: USER,
  todo_list_id: id(900),
  name: `Taak ${n}`,
  description: null,
  planned_date: null,
  position: 100 - n,
  completed_at: null,
  completed_on: null,
  created_at: AT,
  updated_at: AT,
  ...patch,
});
const listRow = (n: number, patch: Record<string, unknown> = {}) => ({
  id: id(n),
  owner_id: USER,
  title: `Lijst ${n}`,
  position: 100 - n,
  created_at: AT,
  updated_at: AT,
  ...patch,
});
const itemRow = (n: number, listId: string) => ({
  id: id(n),
  list_id: listId,
  text: `Item ${n}`,
  done: false,
  position: 1000 - n,
  created_at: AT,
});

function serverWith(options: FakeSupabaseOptions = {}) {
  return fakeSupabase({ maxRows: LIMIT, ...options });
}

const idsOf = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

describe("pull boven de rijlimiet van de server (LST-0078)", () => {
  it("taken: alle rijen, op volgorde", async () => {
    const server = serverWith();
    for (let n = 1; n <= 8; n++) server.seed("tasks", taskRow(n));

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(result.error).toBeNull();
    expect(idsOf(result.data)).toEqual(ids(8).reverse());
  });

  it("taken van één oudere dag: alle rijen", async () => {
    const server = serverWith();
    const done = { completed_on: OLD_DAY, completed_at: AT };
    for (let n = 1; n <= 7; n++) server.seed("tasks", taskRow(n, done));

    const result = await pullTasksForDay(USER, server.client, OLD_DAY);

    expect(idsOf(result.data)).toEqual(ids(7).reverse());
  });

  it("takenlijsten: alle rijen, op volgorde", async () => {
    const server = serverWith();
    for (let n = 1; n <= 7; n++) server.seed("todo_lists", listRow(n));

    const result = await pullTodoListsFromServer(USER, server.client);

    expect(idsOf(result.data)).toEqual(ids(7).reverse());
  });

  it("lijsten: alle rijen, op positie en dan nieuwste eerst", async () => {
    const server = serverWith();
    for (let n = 1; n <= 5; n++) server.seed("lists", listRow(n));
    const newer = { position: 99, created_at: "2026-12-02T00:00:00.000Z" };
    server.seed("lists", listRow(6, newer));

    const result = await pullListsFromServer(USER, server.client);

    expect(result.error).toBeNull();
    expect(idsOf(result.data)).toEqual([5, 4, 3, 2, 6, 1].map(id));
  });

  it("items: ook een lijst met meer items dan de limiet is compleet", async () => {
    const server = serverWith();
    const [long, short, empty, exact] = [id(1), id(2), id(3), id(4)];
    for (let n = 1; n <= 4; n++) server.seed("lists", listRow(n));
    // Opgeslagen in een andere volgorde dan de id's, het hoogste id vooraan:
    // zonder `order` op `id` lijkt een afgekapt antwoord dan compleet.
    for (const n of [18, 13, 11, 16, 12, 17, 15, 14])
      server.seed("list_items", itemRow(n, long));
    server.seed("list_items", itemRow(21, short));
    for (let n = 31; n <= 33; n++) server.seed("list_items", itemRow(n, exact));

    const result = await pullListsFromServer(USER, server.client);

    const items = new Map(result.data.map((l) => [l.id, idsOf(l.items)]));
    expect(result.error).toBeNull();
    expect(items.get(long)).toEqual(
      [18, 17, 16, 15, 14, 13, 12, 11].map((n) => id(n)),
    );
    expect(items.get(short)).toEqual([id(21)]);
    expect(items.get(empty)).toEqual([]);
    expect(items.get(exact)).toEqual([33, 32, 31].map((n) => id(n)));
  });
});

describe("pull onder de rijlimiet (LST-0078)", () => {
  it("blijft één request per pull, ook met precies zoveel rijen als de limiet", async () => {
    const server = serverWith();
    const done = { completed_on: OLD_DAY, completed_at: AT };
    for (let n = 1; n <= LIMIT; n++) {
      server.seed("tasks", taskRow(n));
      server.seed("tasks", taskRow(n + 10, done));
      server.seed("todo_lists", listRow(n));
      server.seed("lists", listRow(n));
      server.seed("list_items", itemRow(n, id(1)));
    }

    await pullTasksFromServer(USER, server.client, TODAY);
    await pullTasksForDay(USER, server.client, OLD_DAY);
    await pullTodoListsFromServer(USER, server.client);
    await pullListsFromServer(USER, server.client);

    expect(server.requests.map((r) => r.table)).toEqual([
      "tasks",
      "tasks",
      "todo_lists",
      "lists",
    ]);
  });
});

describe("tussen twee pagina's (LST-0078)", () => {
  /** Voert `change` uit vlak voordat de server het tweede request beantwoordt. */
  function beforeSecondRequest(
    change: () => ReturnType<typeof failure> | void,
  ) {
    let seen = 0;
    return (request: FakeRequest) => {
      if (request.op !== "select") return null;
      seen += 1;
      return seen === 2 ? (change() ?? null) : null;
    };
  }
  const failure = () => ({ code: "57014", message: "statement timeout" });

  it("verschuivende rijen: niets dubbel en niets kwijt", async () => {
    const server = serverWith({
      errorFor: beforeSecondRequest(() => {
        const rows = server.tables.get("tasks")!;
        // Een al opgehaalde taak weg, de volgorde om, en een nieuwe erbij.
        rows.delete(id(1));
        for (const row of rows.values()) row.position = -Number(row.position);
        server.seed("tasks", taskRow(9));
      }),
    });
    for (let n = 1; n <= 8; n++) server.seed("tasks", taskRow(n));

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(idsOf(result.data).sort()).toEqual(ids(9));
  });

  it("een lijst weg en een lijst erbij: niets dubbel, geen fout", async () => {
    const server = serverWith({
      errorFor: beforeSecondRequest(() => {
        server.tables.get("lists")!.delete(id(2)); // al opgehaald
        server.tables.get("lists")!.delete(id(5)); // nog niet opgehaald
        server.seed("lists", listRow(7));
      }),
    });
    for (let n = 1; n <= 6; n++) server.seed("lists", listRow(n));

    const result = await pullListsFromServer(USER, server.client);

    expect(result.error).toBeNull();
    // De al opgehaalde lijst verdwijnt bij de volgende sync.
    expect(idsOf(result.data).sort()).toEqual([1, 2, 3, 4, 6, 7].map(id));
  });

  it("een item weg en een item erbij: niets dubbel, geen fout", async () => {
    const server = serverWith({
      errorFor: beforeSecondRequest(() => {
        server.tables.get("list_items")!.delete(id(12)); // al opgehaald
        server.tables.get("list_items")!.delete(id(15)); // nog niet opgehaald
        server.seed("list_items", itemRow(17, id(1)));
      }),
    });
    server.seed("lists", listRow(1));
    for (let n = 11; n <= 16; n++) server.seed("list_items", itemRow(n, id(1)));

    const result = await pullListsFromServer(USER, server.client);

    expect(result.error).toBeNull();
    expect(idsOf(result.data[0]!.items).sort()).toEqual(
      [11, 12, 13, 14, 16, 17].map(id),
    );
  });

  it("verdwijnt een lijst voordat zijn overige items komen, dan is de rest leeg", async () => {
    const server = serverWith({
      errorFor: beforeSecondRequest(() => {
        server.tables.get("lists")!.delete(id(1));
        server.tables.get("list_items")!.clear();
      }),
    });
    server.seed("lists", listRow(1));
    server.seed("lists", listRow(2));
    for (let n = 11; n <= 16; n++) server.seed("list_items", itemRow(n, id(1)));

    const result = await pullListsFromServer(USER, server.client);

    expect(result.error).toBeNull();
    expect(idsOf(result.data)).toEqual([id(2), id(1)]);
    expect(server.requests).toHaveLength(2);
  });

  it("ontbreekt de tabel pas op een latere pagina, dan is dat een fout", async () => {
    const missing = { code: "PGRST205", message: "Could not find the table" };
    const server = serverWith({ errorFor: beforeSecondRequest(() => missing) });
    for (let n = 1; n <= 5; n++) server.seed("tasks", taskRow(n));

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(result.missingTable).toBe(false);
    expect(result.error).toEqual(expect.any(String));
  });

  it("mislukt een latere pagina, dan is het hele antwoord een fout zonder data", async () => {
    const options = () => ({ errorFor: beforeSecondRequest(failure) });
    const tasks = serverWith(options());
    const todoLists = serverWith(options());
    const lists = serverWith(options());
    const items = serverWith(options());
    for (let n = 1; n <= 5; n++) {
      tasks.seed("tasks", taskRow(n));
      todoLists.seed("todo_lists", listRow(n));
      lists.seed("lists", listRow(n));
      items.seed("list_items", itemRow(n, id(1)));
    }
    items.seed("lists", listRow(1));

    const results = [
      await pullTasksFromServer(USER, tasks.client, TODAY),
      await pullTodoListsFromServer(USER, todoLists.client),
      await pullListsFromServer(USER, lists.client),
      await pullListsFromServer(USER, items.client),
    ];

    for (const result of results) {
      expect(result.error).toEqual(expect.any(String));
      expect(result.data).toEqual([]);
    }
  });

  it("elke pagina heeft de eigenaar, het venster en een eigen AbortSignal", async () => {
    const server = serverWith();
    for (let n = 1; n <= 8; n++) server.seed("tasks", taskRow(n));

    await pullTasksFromServer(USER, server.client, TODAY);

    expect(server.requests).toHaveLength(3);
    for (const request of server.requests) {
      expect(request.filters).toContainEqual(["owner_id", "eq", USER]);
      expect(request.or).toBe(
        "completed_on.is.null,completed_on.gte.2026-09-08",
      );
      expect(request.signal).toBeInstanceOf(AbortSignal);
    }
    expect(new Set(server.requests.map((r) => r.signal)).size).toBe(3);
  });
});

describe("een antwoord dat niet te vertrouwen is (LST-0078)", () => {
  /** Dezelfde vijf rijen in elke tabel, met één lijst vol items. */
  function filled(alterSelect: FakeSupabaseOptions["alterSelect"]) {
    const server = serverWith({ alterSelect: alterSelect! });
    for (let n = 1; n <= 5; n++) {
      server.seed("tasks", taskRow(n));
      server.seed("todo_lists", listRow(n));
      server.seed("lists", listRow(n));
      server.seed("list_items", itemRow(n, id(1)));
    }
    return server;
  }
  const pullAll = async (server: ReturnType<typeof filled>) => [
    await pullTasksFromServer(USER, server.client, TODAY),
    await pullTodoListsFromServer(USER, server.client),
    await pullListsFromServer(USER, server.client),
  ];

  it.each([null, NaN])(
    "zonder bruikbaar totaal (%s): bladeren tot een lege pagina",
    async (count) => {
      const server = filled((answer) => ({ ...answer, count }));

      const [tasks, todoLists, lists] = await pullAll(server);

      for (const result of [tasks!, todoLists!, lists!]) {
        expect(result.error).toBeNull();
        expect(idsOf(result.data)).toEqual(ids(5).reverse());
      }
      const first = lists!.data.find((list) => list.id === id(1));
      expect(first).toHaveProperty("items.length", 5);
      // Per pull: 3 rijen, 2 rijen, leeg. Voor de items: 2 rijen, leeg.
      expect(server.requests.map((r) => r.table)).toEqual([
        ...Array<string>(3).fill("tasks"),
        ...Array<string>(3).fill("todo_lists"),
        ...Array<string>(3).fill("lists"),
        ...Array<string>(2).fill("list_items"),
      ]);
    },
  );

  it("een lege pagina terwijl er meer zou zijn: fout zonder data, geen nieuwe ronde", async () => {
    const server = filled((answer, request) =>
      request.filters.some(([, op]) => op === "gt")
        ? { data: [], count: 2 }
        : answer,
    );

    for (const result of await pullAll(server)) {
      expect(result.error).toEqual(expect.any(String));
      expect(result.data).toEqual([]);
    }
    expect(server.requests).toHaveLength(6);
  });

  it("steeds dezelfde pagina: fout zonder data, geen nieuwe ronde", async () => {
    const firstPage = new Map<string, Array<{ id: string }>>();
    const server = filled((answer, request) => {
      if (!firstPage.has(request.table))
        firstPage.set(request.table, answer.data);
      return { data: firstPage.get(request.table)!, count: 5 };
    });

    for (const result of await pullAll(server)) {
      expect(result.error).toEqual(expect.any(String));
      expect(result.data).toEqual([]);
    }
    expect(server.requests).toHaveLength(6);
  });
});
