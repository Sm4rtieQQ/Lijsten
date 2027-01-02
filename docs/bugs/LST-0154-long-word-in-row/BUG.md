# LST-0154: a long word in a list item runs under the buttons

**Symptom:** an item with one very long word (44 letters, 360 px wide) does not wrap. The text runs under the pencil and the bin and off the row, also in the drag copy. A task with the same word wraps.

**Cause:** the text in a flex row may shrink (`min-w-0 flex-1`), but a word without a break point only wraps with `break-words`. `TaskRow` passed that class to the text, `ItemRow` did not.

**Fix:** `break-words` is now part of `UiRowText`, the text of both rows, and is gone from `TaskRow`.

**Verify:** `UiRowText.spec.ts` fails without the class. In the browser at 360 and 320 px, browser font 16 and 20 px, with the long word in an open item, a done item, a task with and without a time, and the drag copy: the text wraps and every button stays in the row. The task rows are the same pixel for pixel as before.
