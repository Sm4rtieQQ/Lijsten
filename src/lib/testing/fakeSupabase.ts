import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "../database.types";
import { isUuid } from "../utils";

/**
 * Nep-Supabase voor de specs (LST-0039): echte rijen per tabel, filters
 * (`eq`, `in`, `gt`, `or` met `is.null`/`gte`/`eq`), sortering, geneste
 * relaties, een rijlimiet, idempotente upserts, de `reorder_*`-functies, en
 * schakelaars voor een ontbrekende tabel of functie en voor fouten per
 * request. Raakt nooit een echte server.
 */

export type Row = { id: string } & Record<string, unknown>;
export type PgError = { message: string; code: string };

export interface FakeRequest {
  table: string;
  op: "upsert" | "insert" | "update" | "delete" | "select" | "rpc";
  rows: Row[];
  patch?: Record<string, unknown>;
  filters: Array<[column: string, op: "eq" | "in" | "gt", value: unknown]>;
  or?: string;
  /** De kolommen van een `select`, zoals meegegeven. */
  columns?: string | undefined;
  /** Vraagt de `select` om het totaal (`count: "exact"`)? */
  count?: boolean;
  /** `order` en `limit`; `relation` is de geneste relatie (of haar alias). */
  orders?: Array<{
    relation?: string | undefined;
    column: string;
    ascending: boolean;
  }>;
  limits?: Array<{ relation?: string | undefined; rows: number }>;
  args?: Record<string, unknown>;
  options?: { onConflict?: string; ignoreDuplicates?: boolean };
  signal?: AbortSignal;
}

/** Wat een gelukte `select` teruggeeft. */
interface SelectAnswer {
  data: Row[];
  count: number | null;
}

export interface FakeSupabaseOptions {
  /** Deze tabellen bestaan (nog) niet: elke query geeft `PGRST205`. */
  missingTables?: string[];
  /** Deze functies bestaan (nog) niet: `rpc` geeft `PGRST202`. */
  missingFunctions?: string[];
  /** Eigen fout voor dit request (de server slaat dan niets op). */
  errorFor?: (request: FakeRequest) => PgError | null;
  /**
   * Houdt het antwoord op dit request vast; de server heeft het dan al verwerkt.
   * Komt er een fout uit, dan is dat het antwoord (bv. de verbinding viel weg).
   */
  hold?: (request: FakeRequest) => Promise<PgError | void> | null;
  /** Geen verbinding: elk request gooit `TypeError: Failed to fetch`. */
  offline?: () => boolean;
  /** Het request komt aan, maar het antwoord niet: dezelfde fout als `offline`. */
  answerLost?: () => boolean;
  /**
   * De rijlimiet van de server (PostgREST `db-max-rows`): een `select` geeft
   * er nooit meer, zonder fout. Geldt op elk niveau, dus ook per lijst voor de
   * geneste items. De `count` telt wel alles. Standaard geen limiet.
   */
  maxRows?: number;
  /** Verandert het antwoord op een gelukte `select` (bv. zonder `count`). */
  alterSelect?: (answer: SelectAnswer, request: FakeRequest) => SelectAnswer;
  /**
   * Standaard weigert de nep-server een id dat geen UUID is, zoals Postgres
   * doet (`22P02`, LST-0054): `id` en elke `*_id`-kolom bij insert/upsert en
   * in een update-patch, `eq`/`in`-filters op die kolommen, en de id-lijst van
   * een `reorder_*`. Zet dit op `true` om dat uit te schakelen.
   */
  allowNonUuidIds?: boolean;
}

const invalidUuidError = (value: string): PgError => ({
  code: "22P02",
  message: `invalid input syntax for type uuid: "${value}"`,
});

/** Het eerste id in dit request dat de `uuid`-kolom zou weigeren. */
function firstNonUuid(request: FakeRequest): string | null {
  const values: unknown[] = [];
  const isIdColumn = (column: string) =>
    column === "id" || column.endsWith("_id");
  const addColumns = (record: Record<string, unknown>) => {
    for (const [column, value] of Object.entries(record)) {
      if (isIdColumn(column)) values.push(value);
    }
  };
  for (const [column, , value] of request.filters) {
    if (isIdColumn(column))
      values.push(...(Array.isArray(value) ? value : [value]));
  }
  if (request.op === "insert" || request.op === "upsert") {
    for (const row of request.rows) addColumns(row);
  } else if (request.op === "update") {
    addColumns(request.patch ?? {});
  } else if (request.op === "rpc") {
    const spec = REORDER[request.table];
    if (spec) values.push(...((request.args?.[spec.ids] ?? []) as unknown[]));
  }
  const bad = values.find((v) => typeof v === "string" && !isUuid(v));
  return typeof bad === "string" ? bad : null;
}

export const missingTableError = (table: string): PgError => ({
  code: "PGRST205",
  message: `Could not find the table 'public.${table}' in the schema cache`,
});

const missingFunctionError = (name: string): PgError => ({
  code: "PGRST202",
  message: `Could not find the function public.${name} in the schema cache`,
});

/** De kolom waarop `reorder_*` filtert, per functie. */
const REORDER: Record<string, { table: string; ids: string }> = {
  reorder_tasks: { table: "tasks", ids: "p_task_ids" },
  reorder_todo_lists: { table: "todo_lists", ids: "p_todo_list_ids" },
  reorder_lists: { table: "lists", ids: "p_list_ids" },
  reorder_items: { table: "list_items", ids: "p_item_ids" },
};

function matchesOr(row: Row, expression: string): boolean {
  return expression.split(",").some((part) => {
    const [column, op, ...rest] = part.split(".");
    const value = rest.join(".");
    const cell = row[column!];
    if (op === "is" && value === "null")
      return cell === null || cell === undefined;
    if (op === "eq") return String(cell) === value;
    if (op === "gte") return typeof cell === "string" && cell >= value;
    throw new Error(`fakeSupabase: onbekend or-filter ${part}`);
  });
}

function matches(row: Row, request: FakeRequest): boolean {
  const filtersMatch = request.filters.every(([column, op, value]) => {
    if (op === "eq") return row[column] === value;
    if (op === "gt") return (row[column] as string) > (value as string);
    return (value as unknown[]).includes(row[column]);
  });
  return filtersMatch && (!request.or || matchesOr(row, request.or));
}

/** Sorteert en begrenst de rijen van één niveau (`relation`: genest). */
function orderAndLimit(
  rows: Row[],
  request: FakeRequest,
  maxRows: number,
  relation?: string,
): Row[] {
  const orders = (request.orders ?? []).filter((o) => o.relation === relation);
  const sorted = [...rows].sort((a, b) => {
    for (const { column, ascending } of orders) {
      // Een ontbrekende `position` is 0, de default van de kolom.
      const empty = column === "position" ? 0 : "";
      const [x, y] = [a, b].map((row) => (row[column] ?? empty) as string);
      if (x === undefined || y === undefined) continue;
      if (x < y) return ascending ? -1 : 1;
      if (x > y) return ascending ? 1 : -1;
    }
    return 0;
  });
  const limit = request.limits?.find((l) => l.relation === relation)?.rows;
  return sorted.slice(0, Math.min(limit ?? maxRows, maxRows));
}

/** De geneste relaties in een `select`: `[alias:]tabel(kolommen)`. */
const embedsOf = (columns = "") =>
  [...columns.matchAll(/(?:(\w+):)?(\w+)\([^)]*\)/g)].map((match) => ({
    name: match[1] ?? match[2]!,
    table: match[2]!,
  }));

export function fakeSupabase(options: FakeSupabaseOptions = {}) {
  const tables = new Map<string, Map<string, Row>>();
  const tableOf = (name: string): Map<string, Row> => {
    let table = tables.get(name);
    if (!table) {
      table = new Map();
      tables.set(name, table);
    }
    return table;
  };
  const requests: FakeRequest[] = [];

  const execute = (
    request: FakeRequest,
  ): Promise<{
    data: unknown;
    error: PgError | null;
    count?: number | null;
  }> => {
    requests.push(request);
    if (options.offline?.()) {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (request.op === "rpc") {
      const fn = request.table;
      if (options.missingFunctions?.includes(fn)) {
        return Promise.resolve({ data: null, error: missingFunctionError(fn) });
      }
    } else if (options.missingTables?.includes(request.table)) {
      return Promise.resolve({
        data: null,
        error: missingTableError(request.table),
      });
    }
    if (!options.allowNonUuidIds) {
      const bad = firstNonUuid(request);
      if (bad !== null) {
        return Promise.resolve({ data: null, error: invalidUuidError(bad) });
      }
    }
    const custom = options.errorFor?.(request);
    if (custom) return Promise.resolve({ data: null, error: custom });

    switch (request.op) {
      case "insert":
      case "upsert": {
        const table = tableOf(request.table);
        const ignore =
          request.op === "upsert" && request.options?.ignoreDuplicates;
        for (const row of request.rows) {
          if (table.has(row.id) && !ignore) {
            return Promise.resolve({
              data: null,
              error: {
                code: "23505",
                message: `duplicate key value violates unique constraint "${request.table}_pkey"`,
              },
            });
          }
        }
        for (const row of request.rows) {
          if (!table.has(row.id)) table.set(row.id, { ...row });
        }
        return Promise.resolve({ data: null, error: null });
      }
      case "update": {
        for (const row of tableOf(request.table).values()) {
          if (matches(row, request)) Object.assign(row, request.patch);
        }
        return Promise.resolve({ data: null, error: null });
      }
      case "delete": {
        if (request.filters.length === 0) {
          throw new Error("fakeSupabase: delete zonder filter (bulk-wipe)");
        }
        const table = tableOf(request.table);
        for (const [id, row] of table) {
          if (matches(row, request)) table.delete(id);
        }
        return Promise.resolve({ data: null, error: null });
      }
      case "select": {
        const maxRows = options.maxRows ?? Infinity;
        const found = [...tableOf(request.table).values()].filter((row) =>
          matches(row, request),
        );
        const embeds = embedsOf(request.columns);
        const data = orderAndLimit(found, request, maxRows).map((row) => {
          const copy: Row = { ...row };
          for (const { name, table } of embeds) {
            // De enige geneste relatie van de app: `list_items` in `lists`.
            const nested = [...tableOf(table).values()].filter(
              (child) => child.list_id === row.id,
            );
            copy[name] = orderAndLimit(nested, request, maxRows, name).map(
              (child) => ({ ...child }),
            );
          }
          return copy;
        });
        const count = request.count ? found.length : null;
        const answer = { data, count };
        return Promise.resolve({
          error: null,
          ...(options.alterSelect?.(answer, request) ?? answer),
        });
      }
      case "rpc": {
        const spec = REORDER[request.table];
        if (!spec)
          throw new Error(`fakeSupabase: onbekende functie ${request.table}`);
        const ids = (request.args?.[spec.ids] ?? []) as string[];
        const table = tableOf(spec.table);
        ids.forEach((id, index) => {
          const row = table.get(id);
          if (row) row.position = index;
        });
        return Promise.resolve({ data: null, error: null });
      }
    }
  };

  /** Een builder zoals supabase-js: pas bij `then` gaat het request weg. */
  const builder = (request: FakeRequest) => {
    const chain = {
      eq(column: string, value: unknown) {
        request.filters.push([column, "eq", value]);
        return chain;
      },
      in(column: string, values: unknown[]) {
        request.filters.push([column, "in", values]);
        return chain;
      },
      or(expression: string) {
        request.or = expression;
        return chain;
      },
      gt(column: string, value: unknown) {
        request.filters.push([column, "gt", value]);
        return chain;
      },
      order(
        column: string,
        opts: { ascending?: boolean; referencedTable?: string } = {},
      ) {
        (request.orders ??= []).push({
          relation: opts.referencedTable,
          column,
          ascending: opts.ascending ?? true,
        });
        return chain;
      },
      limit(rows: number, opts: { referencedTable?: string } = {}) {
        (request.limits ??= []).push({ relation: opts.referencedTable, rows });
        return chain;
      },
      abortSignal(signal: AbortSignal) {
        request.signal = signal;
        return chain;
      },
      then<T>(
        resolve: (value: {
          data: unknown;
          error: PgError | null;
          count?: number | null;
        }) => T,
        reject?: (reason: unknown) => T,
      ) {
        const answer = execute(request);
        const held = options.hold?.(request);
        return (
          held
            ? held.then((error) => (error ? { data: null, error } : answer))
            : answer
        )
          .then((answer) => {
            if (options.answerLost?.()) throw new TypeError("Failed to fetch");
            return answer;
          })
          .then(resolve, reject);
      },
    };
    return chain;
  };

  const base = (table: string, op: FakeRequest["op"]): FakeRequest => ({
    table,
    op,
    rows: [],
    filters: [],
  });

  const from = (table: string) => ({
    upsert: (value: Row | Row[], opts?: FakeRequest["options"]) =>
      builder({
        ...base(table, "upsert"),
        rows: Array.isArray(value) ? value : [value],
        ...(opts ? { options: opts } : {}),
      }),
    insert: (value: Row | Row[]) =>
      builder({
        ...base(table, "insert"),
        rows: Array.isArray(value) ? value : [value],
      }),
    update: (patch: Record<string, unknown>) =>
      builder({ ...base(table, "update"), patch }),
    delete: () => builder(base(table, "delete")),
    select: (columns?: string, opts?: { count?: "exact" }) =>
      builder({
        ...base(table, "select"),
        columns,
        count: opts?.count === "exact",
      }),
  });

  const rpc = (fn: string, args: Record<string, unknown>) =>
    builder({ ...base(fn, "rpc"), args });

  return {
    tables,
    requests,
    client: { from, rpc } as unknown as SupabaseClient<Database>,
    seed(table: string, row: Row): void {
      tableOf(table).set(row.id, { ...row });
    },
    rows(table: string): Row[] {
      return [...tableOf(table).values()];
    },
  };
}
