# LST-0135: An empty answer from a proxy counts as sent, and the lists on the device disappear

**Date:** 2026-12-31
**Issue:** LST-0135 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Something between the app and the database (a proxy, a Wi-Fi network) answers instead of the database, with a 404 without a body, a 200 without a body, or a 404 with a JSON array. Expected: a failed attempt; changes wait in the queue and what is on the device stays. Actual:

- Every kind of change leaves the queue as sent. The database never saw it: the change is lost.
- A pull replaces the lists, tasks and to-do lists on the device with nothing, and the pill says synced.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.session.spec.ts`
Run with: `npx --no-install vitest run src/composables/useSync.session.spec.ts`

It uses the installed supabase-js (2.120.0) and the real `lib/supabase`; only `fetch` is fake. 15 of the 16 kinds of change and a pull, each with the three answers: all 48 failed before the fix. A pull answered with a 204 came later and fails without the fix too, so 49 in all. `item.reorder` is not in the table; it takes the same route as `list.reorder`, which is. `src/lib/supabase.spec.ts` covers the check itself.

Not tried with a real proxy or on a real server. `origin/development` has the same library version, no check on answers, and the same `data ?? []` in its pulls (read, not run).

## Root Cause

postgrest-js (`PostgrestBuilder.ts`, `processResponse`) reports these answers as a success:

- 404 without a body: status 204, no error, no data.
- 404 with a JSON array: status 200, no error, an empty set.
- 200 without a body: no error, no data. Meant for `Prefer: return=minimal`.

`applyEntry` in `sync.ts` sees no error and removes the change from the queue.

`selectAll` in `sync.ts` adds to it: `(data ?? [])` turns missing data into an empty set, and without a total an empty page means "complete". So any answer without data and without an error replaces what is on the device. That includes a pull answered with a 204, which some networks use to test the connection.

## What the real database answers

Read in the source of PostgREST 12.2.3, 13.0.4 and 14.2, not measured. Which version the project runs is not known.

| Request                                             | Success                                  | Body                                    | Source                                                                        |
| --------------------------------------------------- | ---------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------- |
| New row (POST, ignore duplicates)                   | 201                                      | empty                                   | `Response.hs`; `UpsertSpec.hs` expects 201 also when every row already exists |
| Update (PATCH), delete (DELETE)                     | 204, also when nothing matches           | empty                                   | `Response.hs`                                                                 |
| Reorder function (rpc, `returns void`)              | 204; before version 10 a 200 with `null` | empty; `null`                           | `Response.hs`, changelog                                                      |
| Pull (GET)                                          | 200 or 206                               | always JSON, `[]` when there is nothing | `SqlFragment.hs`: `coalesce(json_agg(…), '[]')`                               |
| Refusal, also a 404 for a missing table or function | 4xx or 5xx                               | always a JSON object                    | `Error.hs`                                                                    |

**Not certain:** the code has a path where a new row gets a 200 without a body, when the database reports no number of inserted rows. The tests of PostgREST expect 201 for our kind of request, but they ask for the rows back, which the app does not. The fix does not depend on it.

## Chosen Approach

Check the answer in `fetchWithSession`, the one place every database request passes, and guard `selectAll` as well. For a write with an empty 200: ask the database whether it is there. Approved by the commander on 2026-12-31, who added that question.

Always refusing an empty 200 on a write was rejected: if the database does answer a new row that way, the row stays queued for good and blocks everything behind it.

## Fix

`src/lib/supabase.ts`, `isFromDatabase`, only for database requests. Anything that fails it throws the same kind of `TypeError` as in LST-0130: temporary, never parked, with the existing connection text. A pull stopped by `selectAll` (below) shows the existing general sync text.

- **404:** without a body or with a JSON array it fails. With an object it passes, so a missing table or function works as before. A web page passes too: supabase-js already reports that as an error.
- **Success with an empty body on a pull:** fails.
- **Success with an empty body on a write:** 201 and 204 pass. With any other status the app asks once for `lists?select=id&limit=1`, with the same session and the same abort signal, directly through `fetch`. A 2xx with a JSON array: the write counts as sent. Anything else: it fails.
- No response header is used. The check reads a copy, so supabase-js can still read the answer.

`src/lib/sync.ts`, `selectAll`: data that is not an array, without an error, makes the pull fail. This catches a pull answered with a 204. An empty array still shows as empty.

## Notes / Follow-ups

- **Not covered.** In these cases a change still counts as sent although the database never saw it. All of them were there before this fix:
  - A proxy answers a write with an empty 201 or 204. That looks exactly like the real answer.
  - A proxy answers a write with an empty 200 and lets reads through, or the network recovers just before the question. The question shows that the database is there, not that the change arrived.
  - A proxy answers a write with a success and other JSON, such as `{"ok":true}`, or with an error and only `null`, `0`, `false` or `""` as JSON. supabase-js reports no error, or an empty one. A web page is reported as an error.
- **Not covered, pull:** a proxy that answers a pull with a 200 and `[]`. That still shows as empty.
- **Not measured:** the table above comes from the source of PostgREST, not from our own project.
- A pull that gets such an answer is tried up to four times by supabase-js, about 7 seconds, as with a lost connection.
- The first full test run had two failures in a second file. Which one is not known, because the output was not kept. They did not come back in the three full runs after it.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 55c9b12
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.session.spec.ts` → ran with `npx --no-install vitest run src/composables/useSync.session.spec.ts src/lib/supabase.spec.ts`. Result: **PASS**.

```
 Test Files  2 passed (2)
      Tests  166 passed (166)
```

Counter-checks in a scratch copy with the source of 0d67bd0 (same session spec):

| Source                       | Result                                         |
| ---------------------------- | ---------------------------------------------- |
| Both files from the base     | 49 failed, 42 passed: the defect reproduces    |
| Only `supabase.ts` from HEAD | 1 failed (pull answered with a 204), 90 passed |
| Only `sync.ts` from HEAD     | 46 failed, 45 passed                           |

So both parts of the fix are needed. Full suite on HEAD: 92 files, 1393 tests passed. `vue-tsc -p tsconfig.app.json` and `eslint` on the four changed source files: no output.

Not tried with a real proxy or a real server.

### Regression scan

| File                                                              | Change | Note                                                                                                                         |
| ----------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| src/lib/supabase.ts:146-173                                       | OK     | Checks a copy of the answer. 201, 204, non-404 errors pass unread; the app only uses `from` and `rpc`, no HEAD requests.     |
| src/lib/supabase.ts:196-211                                       | OK     | Session check unchanged in effect; the extra question goes through `fetch` directly, once, with the same session and signal. |
| src/lib/sync.ts:1034-1037                                         | OK     | Data that is not an array now throws, on the same path as an incomplete pull.                                                |
| src/composables/useSync.session.spec.ts, src/lib/supabase.spec.ts | OK     | Only additions.                                                                                                              |
| AGENTS.md, CHANGELOG.md                                           | OK     | Match the code.                                                                                                              |

No debug logging left in the diff.

### Required fixes before PR

None. Small note: under Reproduction Steps, "all 48 failed" does not count the pull answered with a 204; the spec now has 49 cases that fail on the base.
