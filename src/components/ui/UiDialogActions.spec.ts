import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";

import UiDialogActions from "./UiDialogActions.vue";

it("UiDialogActions zet de knoppen rechts, in de volgorde van de aanroeper", () => {
  const w = mount(UiDialogActions, {
    slots: { default: "<button>Annuleren</button><button>Opslaan</button>" },
  });
  expect(w.findAll("button").map((button) => button.text())).toEqual([
    "Annuleren",
    "Opslaan",
  ]);
  expect(w.classes()).toEqual(
    expect.arrayContaining(["flex", "justify-end", "gap-2.5"]),
  );
});
