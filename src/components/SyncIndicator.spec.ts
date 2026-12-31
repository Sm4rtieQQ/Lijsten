import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";

import type { SyncStatus } from "../composables/useSync";

/**
 * De mock refs worden in de fabriek gemaakt (echte Vue-refs, zodat `watch`
 * in de component werkt) en via de hoisted holder aan de tests blootgesteld.
 */
const { syncNow } = vi.hoisted(() => ({ syncNow: vi.fn() }));

const holder = vi.hoisted(() => ({
  refs: null as null | {
    status: { value: SyncStatus };
    lastSyncedAt: { value: string | null };
    queueLength: { value: number };
    parked: { value: unknown[] };
  },
}));

vi.mock("../composables/useSync", async () => {
  const { ref } = await import("vue");
  const status = ref<SyncStatus>("synced");
  const lastSyncedAt = ref<string | null>(null);
  const queueLength = ref<number>(0);
  const parked = ref<unknown[]>([]);
  holder.refs = { status, lastSyncedAt, queueLength, parked };
  return {
    useSync: () => ({ status, lastSyncedAt, queueLength, parked, syncNow }),
  };
});
import { useParkedDialog } from "../composables/useParkedDialog";
import SyncIndicator from "./SyncIndicator.vue";
import UiSpinner from "./ui/UiSpinner.vue";

async function mountPill(
  status: SyncStatus,
): Promise<ReturnType<typeof mount>> {
  holder.refs!.status.value = status;
  holder.refs!.lastSyncedAt.value = null;
  holder.refs!.queueLength.value = 0;
  holder.refs!.parked.value = [];
  syncNow.mockClear();
  const wrapper = mount(SyncIndicator);
  await flushPromises();
  return wrapper;
}

describe("SyncIndicator (AGENTS.md §7.4)", () => {
  it("toont bij error het NL-label, de rode dot en geen spinner", async () => {
    const wrapper = await mountPill("error");
    expect(wrapper.attributes("data-collapsed")).toBe("false");
    expect(wrapper.text()).toContain("Fout bij synchroniseren");
    expect(wrapper.findComponent(UiSpinner).exists()).toBe(false);
    expect(wrapper.find('[data-testid="sync-dot"]').exists()).toBe(true);
    expect(wrapper.attributes("data-status")).toBe("error");
  });

  it("klapt na 1,5 s stabiele foutstatus in tot alleen de dot", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await mountPill("error");
      expect(wrapper.attributes("data-collapsed")).toBe("false");

      vi.advanceTimersByTime(1499);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.attributes("data-collapsed")).toBe("false");

      vi.advanceTimersByTime(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.attributes("data-collapsed")).toBe("true");
      // Het label verdwijnt via CSS (`group-data-[collapsed=true]:`), niet via
      // een v-if; jsdom laadt geen stylesheet, dus het attribuut is de
      // component-norm die we hier vastleggen.
      expect(wrapper.find('[data-testid="sync-label"]').exists()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("klapt na 1,5 s ook de synced-status in (zelfde timer/logica)", async () => {
    vi.useFakeTimers();
    try {
      holder.refs!.lastSyncedAt.value = "2026-01-01T10:00:00.000Z";
      const wrapper = await mountPill("synced");
      expect(wrapper.text()).toContain("Gesynchroniseerd");

      vi.advanceTimersByTime(1500);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.attributes("data-collapsed")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });

  it("toont bij syncing alleen een spinner en is de pill uitgeschakeld", async () => {
    const wrapper = await mountPill("syncing");
    expect(wrapper.findComponent(UiSpinner).exists()).toBe(true);
    expect(wrapper.find('[data-testid="sync-dot"]').exists()).toBe(false);
    expect((wrapper.get("button").element as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(wrapper.attributes("data-collapsed")).toBe("false");
  });

  it("legt de actie 'Probeer opnieuw' in de aria-label bij een fout", async () => {
    const wrapper = await mountPill("error");
    expect(wrapper.get("button").attributes("aria-label")).toContain(
      "Probeer opnieuw",
    );
    expect(wrapper.get("button").attributes("aria-label")).toContain(
      "Fout bij synchroniseren",
    );
  });

  it("roept syncNow aan bij een klik op de pill", async () => {
    const wrapper = await mountPill("synced");
    await wrapper.get("button").trigger("click");
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it("ingeklapt (alleen de dot) blijft de pill een klikbare knop", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await mountPill("synced");
      vi.advanceTimersByTime(1500);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.attributes("data-collapsed")).toBe("true");

      const pill = wrapper.get("button");
      expect((pill.element as HTMLButtonElement).disabled).toBe(false);
      await pill.trigger("click");
      expect(syncNow).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("de klikzone krimpt niet mee met een kleine tekstgrootte van de browser (LST-0125)", async () => {
    const wrapper = await mountPill("synced");
    const classes = wrapper.get("button").classes();
    expect(classes).toContain("min-h-touch-grow");
    expect(classes).toContain("group-data-[collapsed=true]:min-w-touch-grow");
    expect(classes.filter((c) => /min-[hw]-\d/.test(c))).toEqual(["min-w-0"]);
  });

  // LST-0115, LST-0124: elke vorm heeft in de stijl zijn eigen kortere vorm.
  // De tekst staat er altijd heel; de stijl verbergt wat niet past.
  it.each([
    ["synced", "today", "synced-time", "Gesynchroniseerd14:05"],
    ["synced", "earlier", "synced-date", "07/12/2026, 09:30"],
    ["synced", "never", "synced-never", "Gesynchroniseerd—"],
    ["synced", "invalid", "synced-never", "Gesynchroniseerd—"],
    ["pending", "today", "pending-time", "In wachtrij14:05"],
    ["pending", "earlier", "pending", "In wachtrij"],
    ["error", "today", "error", "Fout bij synchroniseren"],
    ["syncing", "today", "syncing", ""],
  ] as const)(
    "%s, laatste sync %s: de vorm is %s",
    async (status, when, form, text) => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 8, 15, 0, 0));
        const wrapper = await mountPill(status);
        holder.refs!.lastSyncedAt.value = {
          today: new Date(2026, 11, 8, 14, 5).toISOString(),
          earlier: new Date(2026, 11, 7, 9, 30).toISOString(),
          never: null,
          invalid: "geen datum",
        }[when];
        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.attributes("data-form")).toBe(form);
        expect(wrapper.get("button").text()).toBe(text);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it("het tijdstip achter een datum is een eigen deel, dat apart weg kan (LST-0115)", async () => {
    const wrapper = await mountPill("synced");
    holder.refs!.lastSyncedAt.value = new Date(
      2020,
      11,
      7,
      9,
      30,
    ).toISOString();
    await nextTick();
    expect(wrapper.get('[data-testid="sync-time"]').text()).toBe(
      "07/12/2020, 09:30",
    );
    expect(wrapper.get('[data-testid="sync-clock"]').text()).toBe(", 09:30");
  });

  it("toont bij pending 'In wachtrij' en klapt dan niet in", async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await mountPill("pending");
      expect(wrapper.attributes("data-status")).toBe("pending");
      expect(wrapper.text()).toContain("In wachtrij");
      vi.advanceTimersByTime(5000);
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.attributes("data-collapsed")).toBe("false");
    } finally {
      vi.useRealTimers();
    }
  });

  it("zet status en tijdstip in de tooltip", async () => {
    holder.refs!.queueLength.value = 0;
    const wrapper = await mountPill("synced");
    expect(wrapper.get("button").attributes("title")).toBe(
      "Gesynchroniseerd. Laatste sync: nog niet gesynchroniseerd.",
    );
  });

  // LST-0094: hele zinnen, geen scheidingsteken.
  it.each([
    [
      "pending",
      2,
      "In wachtrij. Laatste sync: 08/12/2026, 14:05. 2 in de wachtrij.",
    ],
    [
      "error",
      1,
      "Fout bij synchroniseren. Laatste sync: 08/12/2026, 14:05. 1 in de wachtrij.",
    ],
    ["syncing", 0, "Synchroniseren… Laatste sync: 08/12/2026, 14:05."],
  ] as const)(
    "%s met %i in de wachtrij: de tooltip bestaat uit zinnen",
    async (status, queued, title) => {
      const wrapper = await mountPill(status);
      holder.refs!.queueLength.value = queued;
      holder.refs!.lastSyncedAt.value = new Date(
        2026,
        11,
        8,
        14,
        5,
      ).toISOString();
      await nextTick();
      expect(wrapper.get("button").attributes("title")).toBe(title);
      holder.refs!.queueLength.value = 0;
    },
  );

  it("is tijdens het synchroniseren niet klikbaar", async () => {
    const wrapper = await mountPill("syncing");
    expect((wrapper.get("button").element as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("toont het tijdstip als de taken: alleen de tijd vandaag, anders met datum", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 8, 15, 0, 0));
      const wrapper = await mountPill("synced");
      holder.refs!.lastSyncedAt.value = new Date(
        2026,
        11,
        8,
        14,
        5,
        9,
      ).toISOString();
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.text()).toContain("14:05");
      expect(wrapper.text()).not.toContain("14:05:");
      expect(wrapper.text()).not.toContain("08/12/2026");

      holder.refs!.lastSyncedAt.value = new Date(
        2026,
        11,
        7,
        9,
        30,
        0,
      ).toISOString();
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.text()).toContain("07/12/2026, 09:30");
      // LST-0068: met een datum geen woord in de pill, wel in de aria-label.
      expect(wrapper.find('[data-testid="sync-label"]').exists()).toBe(false);
      expect(wrapper.get("button").attributes("aria-label")).toContain(
        "Gesynchroniseerd",
      );
      expect(wrapper.get("button").attributes("aria-label")).toContain(
        "07/12/2026, 09:30",
      );

      // Vandaag en een fout houden hun woord.
      holder.refs!.lastSyncedAt.value = new Date(
        2026,
        11,
        8,
        14,
        5,
        0,
      ).toISOString();
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.find('[data-testid="sync-label"]').exists()).toBe(true);
      holder.refs!.lastSyncedAt.value = new Date(
        2026,
        11,
        7,
        9,
        30,
        0,
      ).toISOString();
      holder.refs!.status.value = "error";
      await vi.advanceTimersByTimeAsync(0);
      expect(wrapper.find('[data-testid="sync-label"]').exists()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  // LST-0076: de pill past op 360px naast de knop in zijn rij.
  it.each([
    ["error", "today", "Fout bij synchroniseren", "08/12/2026, 14:05"],
    ["error", "earlier", "Fout bij synchroniseren", "07/12/2026, 09:30"],
    ["error", "never", "Fout bij synchroniseren", "nog niet gesynchroniseerd"],
    ["pending", "today", "In wachtrij14:05", "08/12/2026, 14:05"],
    ["pending", "earlier", "In wachtrij", "07/12/2026, 09:30"],
    ["pending", "never", "In wachtrij", "nog niet gesynchroniseerd"],
  ] as const)(
    "%s, laatste sync %s: de pill toont precies '%s'",
    async (status, when, shown, full) => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 8, 15, 0, 0));
        const wrapper = await mountPill(status);
        holder.refs!.lastSyncedAt.value = {
          today: new Date(2026, 11, 8, 14, 5).toISOString(),
          earlier: new Date(2026, 11, 7, 9, 30).toISOString(),
          never: null,
        }[when];
        await vi.advanceTimersByTimeAsync(0);

        const pill = wrapper.get("button");
        expect(pill.text()).toBe(shown);
        expect(wrapper.find('[data-testid="sync-time"]').exists()).toBe(
          shown.endsWith("14:05"),
        );
        // Tooltip en schermlezer houden de woorden en de volledige datum.
        for (const name of ["title", "aria-label"]) {
          expect(pill.attributes(name)).toContain(shown.replace("14:05", ""));
          expect(pill.attributes(name)).toContain(full);
        }
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ["pending", "In wachtrij23:50", "In wachtrij"],
    ["synced", "Gesynchroniseerd23:50", "08/12/2026, 23:50"],
  ] as const)(
    "%s, opnieuw getekend na middernacht: gisteren telt niet meer als vandaag",
    async (status, before, after) => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date(2026, 11, 8, 23, 58, 0));
        const wrapper = await mountPill(status);
        holder.refs!.lastSyncedAt.value = new Date(
          2026,
          11,
          8,
          23,
          50,
        ).toISOString();
        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.get("button").text()).toBe(before);

        vi.setSystemTime(new Date(2026, 11, 9, 0, 5, 0));
        holder.refs!.queueLength.value = 3; // nieuwe wijziging: opnieuw tekenen
        await vi.advanceTimersByTimeAsync(0);
        expect(wrapper.get("button").text()).toBe(after);
      } finally {
        vi.useRealTimers();
      }
    },
  );
});

describe("SyncIndicator met een geparkeerde wijziging (LST-0070)", () => {
  // Het venster zelf staat in App.vue; zie App.spec.ts.
  const { showParked } = useParkedDialog();
  afterEach(() => {
    showParked.value = false;
  });

  async function mountParked(): Promise<ReturnType<typeof mount>> {
    await mountPill("error").then((pill) => pill.unmount());
    holder.refs!.parked.value = [{}];
    const wrapper = mount(SyncIndicator, { attachTo: document.body });
    await flushPromises();
    return wrapper;
  }

  it("een tik opent het venster en synchroniseert niet", async () => {
    const wrapper = await mountParked();
    const pill = wrapper.get("button");
    expect(pill.text()).toBe("Fout bij synchroniseren");
    expect(pill.attributes("aria-haspopup")).toBe("dialog");
    expect(pill.attributes("aria-label")).toBe(
      "Fout bij synchroniseren. Bekijk niet verstuurde wijzigingen. " +
        "Laatste synchronisatie: nog niet gesynchroniseerd.",
    );
    expect(showParked.value).toBe(false);

    await pill.trigger("click");

    expect(syncNow).not.toHaveBeenCalled();
    expect(showParked.value).toBe(true);
    wrapper.unmount();
  });

  it("zonder geparkeerde wijziging (geen verbinding) probeert een tik het meteen opnieuw", async () => {
    const wrapper = await mountPill("error");
    const pill = wrapper.get("button");
    expect(pill.attributes("aria-haspopup")).toBeUndefined();
    await pill.trigger("click");
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(showParked.value).toBe(false);
  });

  it("na het sluiten komt de focus terug op de pill, ook als die eerst nog synchroniseert", async () => {
    const wrapper = await mountParked();
    const pill = wrapper.get("button");
    await pill.trigger("click");
    holder.refs!.parked.value = [];
    holder.refs!.status.value = "syncing";
    showParked.value = false;
    await flushPromises();
    expect(document.activeElement).toBe(document.body);

    holder.refs!.status.value = "synced";
    await flushPromises();
    expect(document.activeElement).toBe(pill.element);
    wrapper.unmount();
  });

  it("begint er na het sluiten nog een sync, dan komt de focus daarna weer terug", async () => {
    const wrapper = await mountParked();
    const pill = wrapper.get("button");
    /** Eén sync; de browser haalt de focus van een knop die `disabled` wordt. */
    const sync = async (): Promise<void> => {
      holder.refs!.status.value = "syncing";
      await flushPromises();
      pill.element.blur();
      holder.refs!.status.value = "synced";
      await flushPromises();
    };
    await pill.trigger("click");
    holder.refs!.parked.value = [];
    showParked.value = false;
    await flushPromises();
    expect(document.activeElement).toBe(pill.element);
    await sync();
    expect(document.activeElement).toBe(pill.element);

    // Ging de gebruiker zelf weg, dan pakt de pill de focus niet terug.
    pill.element.blur();
    await sync();
    expect(document.activeElement).toBe(document.body);
    wrapper.unmount();
  });

  it("verdwijnt de pagina achter het venster, dan krijgt een andere pill de focus", async () => {
    const opened = await mountParked();
    const other = mount(SyncIndicator, { attachTo: document.body });
    await opened.get("button").trigger("click");
    opened.unmount();
    showParked.value = false;
    await flushPromises();
    expect(document.activeElement).toBe(other.get("button").element);
    other.unmount();
  });
});
