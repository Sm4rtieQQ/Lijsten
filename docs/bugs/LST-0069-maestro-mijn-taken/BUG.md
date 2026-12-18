# LST-0069: Android e2e red since the back link became `< Mijn taken`

**Symptom:** android-e2e on development (run 48106709564, twice): §5 Taken fails with `"Alle taken" is visible`; §4 Notch and §6 Weergave fail as a knock-on.

**Cause:** #99 (LST-0061) renamed the takenlijst back link from `Alle taken` to `Mijn taken`; three Maestro flows still wait for or tap the old text.

**Fix (test-only):** `new-todo-list.yaml`, `tasks-drag.yaml`, `theme-dark-view.yaml` use `Mijn taken`. The home screen also has a `Mijn taken` title, so each detail check adds `assertNotVisible: "Takenlijst .* openen"` (no list card = detail screen), and each return to the overview waits for the list card `Takenlijst ${TASK_LIST} openen`. The toggle's accessible name is `Naar Mijn taken`; Maestro matches the whole name, so it does not collide. The cold-start branch in `tasks-drag.yaml` now taps the card only when the card is visible.

**Verify:** `gh workflow run android-e2e.yml --ref fix/lst-0069-maestro-mijn-taken` green. No other stale `Alle taken` in `.maestro/` or `docs/*.md`.
