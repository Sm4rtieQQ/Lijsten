import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { shallowMount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref, type Ref } from "vue";

const {
  auth,
  lists,
  mockBindSyncUser,
  mockFlushNow,
  mockSyncIfStale,
  mockUserInitiated,
  backFallback,
} = vi.hoisted(() => ({
  mockUserInitiated: vi.fn(() => false),
  mockFlushNow: vi.fn(() => Promise.resolve(true)),
  mockSyncIfStale: vi.fn(() => Promise.resolve()),
  auth: {} as Record<string, unknown>,
  lists: {} as Record<string, unknown>,
  mockBindSyncUser: vi.fn(),
  backFallback: { current: null as null | (() => boolean) },
}));

vi.mock("./composables/useBackNavigation", () => ({
  initBackButton: (fallback: () => boolean) => {
    backFallback.current = fallback;
    return Promise.resolve();
  },
  disposeBackButton: vi.fn(),
}));

vi.mock("./composables/useAuth", () => ({
  useAuth: () => auth,
  wasLastSignOutUserInitiated: mockUserInitiated,
}));
vi.mock("./composables/useLists", () => ({ useLists: () => lists }));
vi.mock("./composables/useSync", () => ({
  bindSyncUser: mockBindSyncUser,
  flushNow: mockFlushNow,
  syncWithServerIfStale: mockSyncIfStale,
  // HomeView laadt de Taken-sectie, en daarmee useTasks (LST-0041).
  onSyncUserChange: vi.fn(),
  getSyncUser: vi.fn(() => null),
  registerPuller: vi.fn(),
  markDirty: vi.fn(),
}));
vi.mock("./composables/useDeepLink", () => ({
  useDeepLink: () => ({}),
  initDeepLink: vi.fn(),
}));

import App from "./App.vue";
import ParkedChangesDialog from "./components/ParkedChangesDialog.vue";
import { useParkedDialog } from "./composables/useParkedDialog";

const user = ref<{ id: string } | null>(null);
const hydrate = vi.fn(() => Promise.resolve());
const reset = vi.fn();

// jsdom kent scrollTo niet; App.vue scrolt naar boven bij een andere pagina (LST-0073).
let scrollTo: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  user.value = null;
  hydrate.mockClear();
  reset.mockClear();
  mockUserInitiated.mockReset();
  mockUserInitiated.mockReturnValue(false);
  mockBindSyncUser.mockClear();
  Object.assign(auth, {
    user,
    initialized: ref(true),
    recovery: ref(false),
    verificationEmail: ref(null),
    justVerified: ref(false),
    init: vi.fn(),
    setJustVerified: vi.fn(),
  });
  Object.assign(lists, {
    activeListId: ref(null),
    activeTodoListId: ref(null),
    activeSection: ref("lists"),
    activeTodoTab: ref("day"),
    hydrate,
    reset,
    refreshData: vi.fn(),
  });
});

describe("App — sessiewissel (AGENTS.md §8.13)", () => {
  let wrapper: VueWrapper | undefined;
  afterEach(() => wrapper?.unmount());

  it("hydrateert niet opnieuw bij een nieuw sessie-object van dezelfde gebruiker", async () => {
    wrapper = shallowMount(App);
    reset.mockClear(); // bij het opstarten zonder sessie wordt altijd één keer geleegd
    user.value = { id: "a" };
    await nextTick();
    expect(hydrate).toHaveBeenCalledTimes(1);

    // Zoals supabase-js doet bij terugkeer naar de app (SIGNED_IN/TOKEN_REFRESHED).
    user.value = { id: "a" };
    await nextTick();
    expect(hydrate).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it("reset en hydrateert wel bij een andere gebruiker, en reset bij uitloggen", async () => {
    wrapper = shallowMount(App);
    reset.mockClear(); // bij het opstarten zonder sessie wordt altijd één keer geleegd
    user.value = { id: "a" };
    await nextTick();
    user.value = { id: "b" };
    await nextTick();
    expect(reset).toHaveBeenCalledTimes(1);
    expect(hydrate).toHaveBeenLastCalledWith("b");

    user.value = null;
    await nextTick();
    expect(reset).toHaveBeenCalledTimes(2);
    expect(mockBindSyncUser).toHaveBeenLastCalledWith(null);
  });

  it("uitloggen door de gebruiker wist de opgeslagen gegevens, een onvrijwillig sessie-einde niet", async () => {
    wrapper = shallowMount(App);
    user.value = { id: "a" };
    await nextTick();

    mockUserInitiated.mockReturnValue(true);
    user.value = null;
    await nextTick();
    expect(reset).toHaveBeenLastCalledWith({ keepStoredData: false });

    user.value = { id: "a" };
    await nextTick();
    mockUserInitiated.mockReturnValue(false);
    user.value = null;
    await nextTick();
    expect(reset).toHaveBeenLastCalledWith({ keepStoredData: true });
  });
});

describe("App — welk scherm een ingelogde gebruiker ziet (LST-0051)", () => {
  let wrapper: VueWrapper | undefined;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
  });

  /** Ingelogd en voorbij het laadscherm (minimaal 400 ms, §8.7). */
  async function mountLoggedIn(): Promise<VueWrapper> {
    wrapper = shallowMount(App);
    user.value = { id: "a" };
    await vi.runAllTimersAsync();
    await nextTick();
    return wrapper;
  }
  /** `v-show` zet `display: none` op de (gestubde) view. */
  const shown = (w: VueWrapper, name: string) =>
    !(w.findComponent({ name }).attributes("style") ?? "").includes(
      "display: none",
    );

  it("geen open lijst of takenlijst: het overzicht", async () => {
    const w = await mountLoggedIn();
    expect(shown(w, "HomeView")).toBe(true);
    expect(shown(w, "ListDetailView")).toBe(false);
    expect(shown(w, "TodoListDetailView")).toBe(false);
  });

  it("een open takenlijst: zijn pagina, niet het overzicht", async () => {
    const w = await mountLoggedIn();
    (lists.activeTodoListId as Ref<string | null>).value = "T1";
    await nextTick();
    expect(shown(w, "HomeView")).toBe(false);
    expect(shown(w, "ListDetailView")).toBe(false);
    expect(shown(w, "TodoListDetailView")).toBe(true);
  });

  it("een open lijst: de lijstpagina", async () => {
    const w = await mountLoggedIn();
    (lists.activeListId as Ref<string | null>).value = "L1";
    await nextTick();
    expect(shown(w, "HomeView")).toBe(false);
    expect(shown(w, "ListDetailView")).toBe(true);
    expect(shown(w, "TodoListDetailView")).toBe(false);
  });
});

describe("App — een andere pagina begint bovenaan (LST-0073)", () => {
  let wrapper: VueWrapper | undefined;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
  });

  async function mountLoggedIn(): Promise<void> {
    wrapper = shallowMount(App);
    user.value = { id: "a" };
    await vi.runAllTimersAsync();
    await nextTick();
    scrollTo.mockClear(); // het openen van de app zelf telt niet
  }

  it("een lijst openen en sluiten scrolt naar boven", async () => {
    await mountLoggedIn();
    const active = lists.activeListId as Ref<string | null>;
    active.value = "L1";
    await nextTick();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    active.value = null;
    await nextTick();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("een takenlijst openen en wisselen van sectie scrollt naar boven", async () => {
    await mountLoggedIn();
    (lists.activeTodoListId as Ref<string | null>).value = "T1";
    await nextTick();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    (lists.activeSection as Ref<string>).value = "tasks";
    await nextTick();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("wisselen tussen Overzicht en Per dag scrolt naar boven (LST-0088)", async () => {
    await mountLoggedIn();
    (lists.activeTodoTab as Ref<string>).value = "overview";
    await nextTick();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it("een update binnen de pagina scrolt niet", async () => {
    await mountLoggedIn();
    (lists.activeListId as Ref<string | null>).value = "L1";
    await nextTick();
    scrollTo.mockClear();
    // Een token-verversing geeft hetzelfde account een nieuw sessie-object: de
    // open lijst blijft staan en de scrollstand ook.
    user.value = { id: "a" };
    await vi.runAllTimersAsync();
    await nextTick();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe("App — terugknop op de auth-schermen (AGENTS.md §8.13)", () => {
  let wrapper: VueWrapper | undefined;
  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
  });

  /** Mount en laat de minimumtoonduur van het laadscherm verstrijken. */
  async function mountPastSplash(): Promise<() => boolean> {
    vi.useFakeTimers();
    wrapper = shallowMount(App);
    await vi.advanceTimersByTimeAsync(500);
    const fallback = backFallback.current;
    if (!fallback) throw new Error("initBackButton is niet aangeroepen");
    return fallback;
  }

  it("verificatiescherm → terug naar inloggen", async () => {
    const back = await mountPastSplash();
    const verificationEmail = auth.verificationEmail as { value: unknown };
    verificationEmail.value = "piet@voorbeeld.nl";
    expect(back()).toBe(true);
    expect(verificationEmail.value).toBeNull();
  });

  it("herstelscherm → terug (recovery uit)", async () => {
    const back = await mountPastSplash();
    const recovery = auth.recovery as { value: boolean };
    recovery.value = true;
    expect(back()).toBe(true);
    expect(recovery.value).toBe(false);
  });

  it("inlogscherm of ingelogd zonder open scherm → niet afgehandeld (minimaliseren)", async () => {
    const back = await mountPastSplash();
    expect(back()).toBe(false);
    user.value = { id: "a" };
    await nextTick();
    expect(back()).toBe(false);
  });
});

describe("App — wisselen van app/tabblad (AGENTS.md §7.3/§7.4)", () => {
  let wrapper: VueWrapper | undefined;
  afterEach(() => {
    wrapper?.unmount();
    vi.useRealTimers();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
  });

  function setVisibility(value: "visible" | "hidden"): void {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }

  it("naar de achtergrond → meteen versturen; terug → (begrensde) pull", async () => {
    vi.useFakeTimers();
    mockFlushNow.mockClear();
    mockSyncIfStale.mockClear();
    wrapper = shallowMount(App);
    user.value = { id: "a" };
    await nextTick();

    setVisibility("hidden");
    expect(mockFlushNow).toHaveBeenCalledOnce();

    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(1000);
    expect(mockSyncIfStale).toHaveBeenCalledOnce();
  });
});

describe("App — Weergave (LST-0053)", () => {
  afterEach(() => {
    localStorage.removeItem("lijstjes:theme");
    delete document.documentElement.dataset.theme;
  });

  it("past bij het starten het onthouden thema van dit toestel toe", () => {
    localStorage.setItem("lijstjes:theme", "dark");
    const wrapper = shallowMount(App);
    expect(document.documentElement.dataset.theme).toBe("dark");
    wrapper.unmount();
  });
});

describe("App — venster met niet verstuurde wijzigingen (LST-0070)", () => {
  it("staat los van de pagina's en sluit met `close`", async () => {
    const { showParked } = useParkedDialog();
    user.value = { id: "a" };
    const wrapper = shallowMount(App);
    expect(wrapper.findComponent(ParkedChangesDialog).exists()).toBe(false);

    showParked.value = true;
    await nextTick();
    const dialog = wrapper.findComponent(ParkedChangesDialog);
    expect(dialog.exists()).toBe(true);

    dialog.vm.$emit("close");
    await nextTick();
    expect(showParked.value).toBe(false);
    expect(wrapper.findComponent(ParkedChangesDialog).exists()).toBe(false);
    wrapper.unmount();
  });
});
