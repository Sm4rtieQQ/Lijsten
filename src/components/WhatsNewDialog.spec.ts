import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import type { User } from "@supabase/supabase-js";

import type { WhatsNewData } from "../lib/whatsNew";

const { data } = vi.hoisted(() => ({
  data: { version: "1.8.1", release: null } as WhatsNewData,
}));
vi.mock("../lib/whatsNewData", () => ({ whatsNewData: data }));

import HomeView from "./HomeView.vue";
import WhatsNewDialog from "./WhatsNewDialog.vue";
import { useAuth } from "../composables/useAuth";
import { handleBack } from "../composables/useBackNavigation";
import { prepareWhatsNew, useWhatsNew } from "../composables/useWhatsNew";
import { loadSeenVersion, saveSeenVersion } from "../lib/storage";
import { stubDialog } from "../lib/testing/dialogStub";

const ACCOUNT_BUTTON = 'button[aria-label="Account en acties"]';
const MENU_LINE = '[data-testid="whats-new-open"]';

let restoreDialog: () => void;
const wrappers: VueWrapper[] = [];

function show(component: typeof HomeView | typeof WhatsNewDialog): VueWrapper {
  const wrapper = mount(component, { attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}

const popup = (): HTMLDialogElement | null =>
  document.querySelector('[data-testid="whats-new"]');
/** Openen loopt via de watch van UiDialog, die een tick later `showModal` doet. */
async function settle(): Promise<void> {
  await nextTick();
  await nextTick();
}
const isOpen = (): boolean => popup()?.hasAttribute("open") ?? false;

beforeEach(() => {
  restoreDialog = stubDialog();
  localStorage.clear();
  useWhatsNew().open.value = false;
  data.release = {
    version: "1.8.0",
    lines: [
      { lead: "Mijn taken.", text: "Nu met takenlijsten." },
      { lead: "Zoeken.", text: "Vind <i>alles</i> terug." },
      { lead: "Sneller.", text: "De app start vlotter." },
    ],
  };
  useAuth().user.value = { email: "piet@voorbeeld.nl" } as unknown as User;
});
afterEach(() => {
  for (const wrapper of wrappers.splice(0)) wrapper.unmount();
  document.body.innerHTML = "";
  useAuth().user.value = null;
  restoreDialog();
});

describe("WhatsNewDialog (§8.21)", () => {
  it("toont versie, titel, de regels als tekst en Sluiten", async () => {
    saveSeenVersion("a", "1.7.0");
    prepareWhatsNew("a");
    const wrapper = show(WhatsNewDialog);
    await settle();

    expect(isOpen()).toBe(true);
    const dialog = wrapper.get('[data-testid="whats-new"]');
    expect(dialog.text()).toContain("Versie 1.8.0");
    const title = dialog.get("h2");
    expect(title.text()).toBe("Wat is er nieuw");
    expect(dialog.attributes("aria-labelledby")).toBe(title.attributes("id"));
    expect(dialog.findAll("li").map((li) => li.text())).toEqual([
      "Mijn taken. Nu met takenlijsten.",
      "Zoeken. Vind <i>alles</i> terug.",
      "Sneller. De app start vlotter.",
    ]);
    expect(dialog.find("li i").exists()).toBe(false);
    expect(dialog.get("ul ~ div button").text()).toBe("Sluiten");
  });

  it("sluit met Sluiten en met de terugknop", async () => {
    const wrapper = show(WhatsNewDialog);
    const { openWhatsNew } = useWhatsNew();

    openWhatsNew();
    await settle();
    expect(isOpen()).toBe(true);
    await wrapper.get("ul ~ div button").trigger("click");
    expect(isOpen()).toBe(false);

    openWhatsNew();
    await settle();
    expect(isOpen()).toBe(true);
    expect(handleBack()).toBe(true);
    await nextTick();
    expect(isOpen()).toBe(false);
  });

  it("opent niet zonder nieuws, en bestaat niet als geen release regels heeft", async () => {
    saveSeenVersion("a", "1.8.0");
    prepareWhatsNew("a");
    show(WhatsNewDialog);
    await settle();
    expect(isOpen()).toBe(false);

    data.release = null;
    const empty = show(WhatsNewDialog);
    expect(empty.find("dialog").exists()).toBe(false);
  });

  it("opent niet bovenop een andere dialoog en telt dan niet als gezien", async () => {
    saveSeenVersion("a", "1.7.0");
    prepareWhatsNew("a");
    const other = document.createElement("dialog");
    document.body.append(other);
    other.showModal();

    show(WhatsNewDialog);
    await settle();

    expect(isOpen()).toBe(false);
    expect(loadSeenVersion("a")).toBe("1.7.0");
  });
});

describe("Accountmenu — de regel Wat is er nieuw (§8.8)", () => {
  it("staat tussen Weergave en Account", async () => {
    const wrapper = show(HomeView);
    await wrapper.get(ACCOUNT_BUTTON).trigger("click");
    const items = wrapper
      .findAll("#account-panel > *")
      .map((el) => el.text().trim());
    expect(items).toEqual([
      "Weergave",
      "LichtDonkerSysteem",
      "Wat is er nieuw",
      "Account",
      "piet@voorbeeld.nl",
      "Uitloggen",
    ]);
  });

  it("sluit het menu, zet de focus op de menuknop en opent de popup", async () => {
    show(WhatsNewDialog);
    const wrapper = show(HomeView);
    const button = wrapper.get(ACCOUNT_BUTTON);
    await button.trigger("click");

    await wrapper.get(MENU_LINE).trigger("click");
    // De dialoog geeft de focus terug aan wat hem had bij het openen.
    expect(document.activeElement).toBe(button.element);
    await nextTick();

    expect(button.attributes("aria-expanded")).toBe("false");
    expect(isOpen()).toBe(true);
  });

  it("ontbreekt zolang geen enkele release regels heeft", () => {
    data.release = null;
    expect(show(HomeView).find(MENU_LINE).exists()).toBe(false);
  });
});
