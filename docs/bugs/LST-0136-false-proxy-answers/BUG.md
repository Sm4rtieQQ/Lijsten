# LST-0136: Some false answers from a proxy still count as sent, or empty the lists

**Date:** 2026-12-31
**Issue:** LST-0136 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Something between the app and the database (a proxy, a Wi-Fi network) answers instead of the database. LST-0135 stopped the answers without a body. Two groups were left:

- A change that gets a success with other JSON (`{"ok":true}`, `[]`, `null`), or an error with only `null`, `0`, `false` or `""` as JSON, leaves the queue as sent. The database never saw it: the change is lost.
- A pull that gets a 200 with `[]` replaces the lists, tasks and to-do lists on the device with nothing, until the next real pull.

Expected: a failed attempt; changes wait in the queue and what is on the device stays. An account that is really empty still shows as empty.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.session.spec.ts`
Run with: `npx --no-install vitest run src/composables/useSync.session.spec.ts`

It uses the installed supabase-js and the real `lib/supabase`; only `fetch` is fake. All 16 kinds of change (`item.reorder` is new in the table), each with six answers, and one pull: 97 cases, all failing without the fix. Five more fail without it because they count the extra question. The case for an account that is really empty, with a readable total, passed before the fix and must keep passing.

Not tried with a real proxy or on a real server.

## Root Cause

`isFromDatabase` in `src/lib/supabase.ts` accepts every success with a body, every 201, and every error other than a 404, without looking further. postgrest-js (`PostgrestBuilder.ts`, `processResponse`) then reports:

- a success with any JSON as a success, with that JSON as `data`. A change ignores `data`.
- an error with `null`, `0`, `false` or `""` as an `error` with that value. `guarded` in `sync.ts` tests `error ? … : ok`, so it sees no error.

For a pull, `selectAll` in `sync.ts` treats an empty page without a total as "complete".

## What the real database answers

Read in the source of PostgREST 12.2.3, 13.0.4 and 14.2, not measured. Which version the project runs is not known. The answers per kind of change are in the BUG.md of LST-0135.

| Question                                          | Answer                                                              | Source                         |
| ------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------ |
| One row as an object, and there is one            | 200 with the row as an object                                       | documented for `.single()`     |
| One row as an object, and there is none           | 406 with an error object, code `PGRST116`                           | `Error.hs`                     |
| May a browser read the total (`Content-Range`)?   | yes, it is in the list of exposed headers                           | `Cors.hs`                      |
| Does the gateway of a self-hosted Supabase agree? | its settings add no list of their own (Kong 3.9.0, only the source) | `kong.yml`, `cors/handler.lua` |

**Not proven:** what the gateway of the hosted Supabase project does with these headers. The fix does not depend on it: a total that cannot be read costs one extra question. The Android app has no `CapacitorHttp` in its settings, so it uses the `fetch` of the WebView and the same rules as a browser.

## Chosen Approach

Everything in `isFromDatabase`, no change in `sync.ts`. When an answer is uncertain, ask the database one question that something repeating `[]` or `{"ok":true}` cannot pass. Approved by the commander on 2026-12-31, with conditions on what counts as an answer.

Comparing with what is on the device (ask only when the answer is empty and the device has rows) was not chosen: with a readable total there is no extra request anyway, and it would need knowledge of the device in the pull.

## Fix

`src/lib/supabase.ts`. Anything that fails throws the same `TypeError` as in LST-0130 and LST-0135: temporary, never parked, with the existing texts.

- **Success on a change:** an empty 201 and a 204 count as sent. Any other success goes to the question. The reorder function of a PostgREST before version 10 (200 with `null`) costs one extra question and still counts as sent.
- **Error with only `null`, `0`, `false` or `""`:** fails, without a question. An error with an object passes unchanged, so a missing function, no access and a duplicate row work as before.
- **Pull with exactly `[]`:** with a readable total it passes, without an extra request. Without one it goes to the question.
- **The question** (`isOneRow`): `lists?select=id&limit=1`, as one object. A 200 with an `id` or a 406 with a `code`, both as text: the database is there. Anything else, also a question that fails: the first answer counts as a lost connection. The old question accepted any list, so a proxy that answers everything with `[]` passed.

## Notes / Follow-ups

- **Cost without a readable total:** one small request per empty pull. A pull that reads on until an empty page asks one question for that last page too.
- **Not covered.** In these cases a false answer still counts: the change leaves the queue, or the pull empties the device until the next real pull.
  - A proxy answers a change with an empty 201 or 204. That looks exactly like the real answer.
  - A proxy answers a change with another false success and lets reads through, or the network recovers just before the question. The same for a pull that gets `[]`.
  - A proxy answers a pull with `[]` and a `Content-Range` with a total. Then there is no question.
  - A proxy answers everything with a 200 and an object that has its own text `id`. No proxy that does this is known.
- **Risk:** if something between the app and the database changes the 406, a sync fails for a person without lists, but only when the question is asked. That can also be for an empty pull of tasks or to-do lists. The app then shows the existing connection text, and nothing says that the server did answer. The same holds for a PostgREST so old that its errors have no code.

## Verification

**Verdict:** PASS

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 1a4a94e
**Score:** 9 / 10

### Reproduction

**Failing test (3a):** `useSync.session.spec.ts` and `supabase.spec.ts`: 307 passed.

Counter-check in a scratch copy, with `supabase.ts` from the base branch and the specs of this branch:

- `useSync.session.spec.ts`: 102 failed, 113 passed. With the fix: 215 passed.
- `supabase.spec.ts`: 20 failed, 72 passed.

The 102 are the 96 changes (16 kinds, 6 answers), the pull that gets `[]`, the empty account without a readable total, and four cases with an uncertain answer.

Not tried with a real proxy or on a real server. The answers of PostgREST come from its source and were not checked in this verification.

### Regression scan

- `supabase.ts`: an error with an object, an error without a body other than a 404, and an empty 201 or 204 pass as before. The question keeps the session and the abort signal.
- `sync.ts` (unchanged): a pull with `null` or an object still fails in `selectAll`. No `.from` or `.rpc` outside this file.
- Specs: no cases removed.

### Required fixes before PR

None. After this commit only a comment in `supabase.ts` and Markdown changed.
