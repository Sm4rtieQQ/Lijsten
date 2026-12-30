# LST-0078: Rows above the server's row limit go missing in a pull

**Date:** 2026-12-30
**Issue:** LST-0078 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

Every pull asks for all its rows in one request and takes the answer as complete. A server can cap the number of rows per request and does not report that as an error. An account above that cap would lose the rest on the device: tasks missing, and an open-task count that is too low. Found by reading the code; no user has reported it. This project's own cap is not known, and the fix must not depend on it.

## Reproduction Steps

**Failing test (3a):** `src/lib/sync.paging.spec.ts`
Run with: `npx vitest run src/lib/sync.paging.spec.ts`

The fake server (`maxRows` in `src/lib/testing/fakeSupabase.ts`) cuts every select off at 3 rows, on every level, without an error. At diagnosis the spec had 9 tests: 8 failed on the unfixed code, and `blijft één request per pull` passed by design (it guards the cost of the fix). Eight more tests were added with the fix.

## Root Cause

The four pull functions in `src/lib/sync.ts` (`pullListsFromServer`, `pullTasksFromServer`, `pullTasksForDay`, `pullTodoListsFromServer`) ask for no total and do not compare what came back with anything. PostgREST applies `db-max-rows` as a silent `LIMIT`: status 200, no error. It applies it on every level (`treeRestrictRange` in PostgREST's `Plan.hs`; its spec `QueryLimitedSpec.hs`, "works on all levels"), so the nested `list_items` are cut off per list too. The nested select has no order, so which items go missing is arbitrary. The composables then replace the local state with the short answer (`pullFromServer` in `useTasks.ts`, `useLists.ts`, `useTodoLists.ts`).

## Chosen Approach

Ask for the total with every select (`count: "exact"`) and, only when rows are missing, fetch the next pages by `id` (keyset, not offset). Any failure makes the whole pull an error without data. Approved by the commander on 2026-12-30, with conditions on ordering, termination, a missing count and rows changing between pages.

Rejected: only detecting the cut-off (such an account would never sync in again), offset paging (rows shift between pages), and a nested `count` for the items (an aggregate, which PostgREST disables by default).

## Fix

`selectAll` in `src/lib/sync.ts`, used by all four pull functions:

- Each page is ordered by `id` and starts after the last `id` received. Ids are unique and never change, so reordering, adding or deleting rows between pages gives no doubles and skips no row that was there all along.
- The count is in the same request as the page, with the cursor filter in it, so it means "what is left from here". Received that many: complete. An account under the limit keeps one request per pull.
- No usable count (null or not a number): not proven complete, so it pages on until an empty page.
- A page that is empty, or does not get past the cursor, while there should be more: an error, never another round.
- A missing table is recognised on the first page only, as before. On a later page it is an error.
- The display order is made on the device; the lists pull now does that too.
- Items: the lists select embeds `list_items` twice, as `items` (by `id`) and as `last_item` (highest `id`, `limit 1`). If `last_item` is not among the items, that list was cut off and the rest is fetched from `list_items` with the same helper. A list that disappeared meanwhile gives an empty rest.

Only documented select forms are used:

- [Embeds under an alias, one table twice](https://docs.postgrest.org/en/v13/references/api/resource_embedding.html#embedded-filters), with order and limit per embed. Both embeds have their own alias because PostgREST matches a name against the table name as well as the alias.
- [`Prefer: count=exact`](https://docs.postgrest.org/en/v13/references/api/pagination_count.html#exact-count) and [`db-max-rows`](https://docs.postgrest.org/en/v13/references/configuration.html#db-max-rows).
- supabase-js: [`select` with `count`](https://supabase.com/docs/reference/javascript/select), [`order`](https://supabase.com/docs/reference/javascript/order) and [`limit`](https://supabase.com/docs/reference/javascript/limit) with `referencedTable`, [`gt`](https://supabase.com/docs/reference/javascript/gt).

## Verification

## Notes / Follow-ups

- **Before the release:** one normal sync against the real server with this build, checking that lists with their items, task lists and tasks all arrive. The specs use a fake server; the live project was not queried.
- A row added between two pages with an `id` before the cursor arrives with the next sync.
- This project's row limit is not known, so it is not known whether any account was affected.
