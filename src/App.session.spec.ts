import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VueWrapper } from "@vue/test-utils";

/**
 * Starten en uitloggen terwijl de inlogserver niet antwoordt (LST-0132,
 * LST-0133, LST-0134). Met de echte `App.vue`, supabase-js en sync; alleen
 * `fetch` is nep. Elke start laadt alle modules opnieuw, op dezelfde opslag:
 * zo gaat het ook als de app opnieuw opent.
 */

type State = "ok" | "geen verbinding" | "inlogserver weg" | "te druk" | "hangt";

const server = vi.hoisted(() => {
  const server = {
    state: "ok" as State,
    /** Weigert de inlogserver de sessie echt? */
    refuses: false,
    requests: [] as string[],
    /** Verzoeken naar dit pad wachten tot `release`. */
    holds: null as string | null,
    release: () => {},
    answer: null as ((request: Request) => Promise<Response>) | null,
  };
  // Anders horen de vorige starts mee, als waren het andere tabbladen.
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubEnv("VITE_SUPABASE_URL", "https://nep.example");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "sb_publishable_nep");
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const signal = init?.signal;
    signal?.throwIfAborted();
    const request = new Request(url, { ...init, signal: null });
    const { pathname, search } = new URL(request.url);
    const token = request.headers.get("Authorization")?.split(" ")[1];
    server.requests.push(`${request.method} ${pathname}${search} ${token}`);
    if (server.state === "geen verbinding")
      throw new TypeError("Failed to fetch");
    const held = server.holds !== null && pathname.endsWith(server.holds);
    if (server.state === "hangt" || held)
      await new Promise<void>((resolve, reject) => {
        signal?.addEventListener("abort", () => reject(signal.reason));
        if (!held) return;
        const before = server.release;
        server.release = () => (before(), resolve());
      });
    return server.answer!(request);
  });
  return server;
});

vi.mock("./lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

const KEY = "sb-nep-auth-token";
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b1";
const LIST = "00000000-0000-4000-8001-000000000001";
const TODO_LIST = "00000000-0000-4000-8002-000000000001";
const TASK = "00000000-0000-4000-8004-000000000001";
const START = new Date("2026-12-30T10:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const base64 = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/=+$/, "");

let tokens = 0;
/** Een sessie zoals de inlogserver die geeft. */
function session(id: string, expiresAt = Date.now() + HOUR) {
  tokens += 1;
  const exp = Math.floor(expiresAt / 1000);
  return {
    access_token: `${base64({ alg: "HS256" })}.${base64({ exp, sub: id, n: tokens })}.c2ln`,
    refresh_token: `ververs-${id.at(-2)}-${tokens}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    user: { id, email: `${id.at(-2)}@example.test` },
  };
}

const at = { created_at: START, updated_at: START };
const ROWS: Record<string, unknown[]> = {
  lists: [
    {
      id: LIST,
      title: "Boodschappen",
      position: 0,
      ...at,
      items: [],
      last_item: [],
    },
  ],
  todo_lists: [{ id: TODO_LIST, title: "Klussen", position: 0, ...at }],
  tasks: [
    {
      id: TASK,
      todo_list_id: TODO_LIST,
      name: "Bellen",
      description: "",
      planned_date: null,
      position: 0,
      completed_at: null,
      completed_on: null,
      ...at,
    },
  ],
};

server.answer = async (request) => {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/auth/")) {
    if (request.method !== "GET") return new Response(null, { status: 201 });
    const rows = ROWS[url.pathname.split("/").at(-1)!] ?? [];
    return json(rows, 200, { "content-range": `0-9/${rows.length}` });
  }
  if (server.state === "inlogserver weg")
    return json({ message: "unavailable" }, 503);
  if (server.state === "te druk")
    return json(
      { error_code: "over_request_rate_limit", message: "Te vaak" },
      429,
    );
  if (url.pathname.endsWith("/logout"))
    return new Response(null, { status: 204 });
  if (url.pathname.endsWith("/user")) return json({ id: B, email: "b@x.test" });
  const body = await request.json();
  if (url.searchParams.get("grant_type") === "password")
    return json(session(body.email.startsWith("b") ? B : A));
  if (server.refuses)
    return json(
      {
        error_code: "refresh_token_not_found",
        message: "Refresh Token Not Found",
      },
      400,
    );
  return json(session(A));
};

const store = (id = A) =>
  localStorage.setItem(KEY, JSON.stringify(session(id)));
const storedId = () =>
  JSON.parse(localStorage.getItem(KEY) ?? "null")?.user.id ?? null;
const sent = (part: string) =>
  server.requests.filter((request) => request.includes(part));

let wrapper: VueWrapper | undefined;

/** De app opent: alle modules opnieuw, de opslag van dit apparaat blijft. */
async function start() {
  wrapper?.unmount();
  // Van de vorige start loopt niets door. Dit zet ook de klok terug.
  const now = Date.now();
  vi.clearAllTimers();
  vi.setSystemTime(now);
  vi.resetModules();
  const { mount } = await import("@vue/test-utils");
  const { default: App } = await import("./App.vue");
  const { useAuth, wasLastSignOutUserInitiated } =
    await import("./composables/useAuth");
  const { useLists } = await import("./composables/useLists");
  const { useTasks } = await import("./composables/useTasks");
  const { useSync } = await import("./composables/useSync");
  const { readAuthLog } = await import("./lib/authLog");
  server.requests = [];
  wrapper = mount(App, {
    global: {
      stubs: {
        HomeView: true,
        ListDetailView: true,
        LoginView: true,
        PullToRefresh: true,
        ResetPasswordView: true,
        SplashView: true,
        TodoListDetailView: true,
      },
    },
  });
  return {
    auth: useAuth(),
    lists: useLists(),
    tasks: useTasks(),
    sync: useSync(),
    wasLastSignOutUserInitiated,
    readAuthLog,
  };
}
type Started = Awaited<ReturnType<typeof start>>;

function screen() {
  const html = wrapper!.html();
  if (html.includes("splash-view-stub")) return "laadscherm";
  if (html.includes("reset-password-view-stub")) return "herstel";
  if (html.includes("login-view-stub")) return "inlogscherm";
  return html.includes("home-view-stub") ? "overzicht" : html;
}

/** Zoveel ms duurt het, in stappen van 100 ms. */
async function untilDone(done: () => boolean): Promise<number> {
  let ms = 0;
  for (; ms < 90_000 && !done(); ms += 100) await wait(100);
  return ms;
}
const untilLoaded = () => untilDone(() => screen() !== "laadscherm");

async function signOut({ auth }: Started): Promise<number> {
  let done = false;
  void auth.signOut().then(() => (done = true));
  return untilDone(() => done);
}

/** Volgens de diagnoselog: logde de gebruiker zelf uit? */
const signedOutBy = ({ readAuthLog }: Started) =>
  new Set(
    readAuthLog()
      .filter((entry) => entry.event === "SIGNED_OUT")
      .map((entry) => entry.userInitiated),
  );

/** Eén keer gewoon gebruikt: lijsten en taken staan op het apparaat. */
async function usedBefore(): Promise<Started> {
  store();
  const app = await start();
  await untilLoaded();
  await wait(1_000);
  expectOwnData(app);
  return app;
}

function expectOwnData({ lists, tasks }: Started) {
  expect(screen()).toBe("overzicht");
  expect(lists.lists.value.map((list) => list.id)).toEqual([LIST]);
  expect(tasks.tasks.value.map((task) => task.id)).toEqual([TASK]);
}

/** Al eerder gebruikt; nu opent de app met een verlopen sessie. */
async function startExpired(state: State): Promise<Started> {
  await usedBefore();
  vi.setSystemTime(Date.now() + 2 * HOUR);
  server.state = state;
  return start();
}

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  localStorage.clear();
  server.state = "ok";
  server.refuses = false;
  server.holds = null;
  server.release = () => {};
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
  vi.clearAllTimers();
  vi.useRealTimers();
  window.location.hash = "";
});

describe("starten met een verlopen sessie (LST-0132)", () => {
  it.each<State>(["geen verbinding", "inlogserver weg", "te druk", "hangt"])(
    "%s: meteen de eigen lijsten en taken, en er vertrekt niets naar de database",
    async (state) => {
      const app = await startExpired(state);

      expect(await untilLoaded()).toBeLessThanOrEqual(3_000);
      expectOwnData(app);

      // Ook als verversen intussen mislukt is.
      await wait(10 * MINUTE);
      expectOwnData(app);
      expect(sent("/rest/")).toEqual([]);
      expect(storedId()).toBe(A);
      expect(app.auth.user.value?.id).toBe(A);
    },
  );

  it("bij te veel verzoeken probeert supabase-js het rustig opnieuw", async () => {
    await startExpired("te druk");
    await wait(30 * MINUTE);

    // 8 in 25 s, dan 60 s niets.
    expect(sent("/token").length).toBeLessThanOrEqual(8 * 22);
  });

  it.each<State>(["geen verbinding", "inlogserver weg", "te druk"])(
    "%s: lukt verversen weer, dan gaat het synchroniseren vanzelf verder",
    async (state) => {
      const app = await startExpired(state);
      await wait(MINUTE);
      expect(app.sync.status.value).toBe("error");

      server.state = "ok";
      server.requests = [];
      await wait(2 * MINUTE);

      expect(app.sync.status.value).toBe("synced");
      expect(sent("GET /rest/v1/lists")).toHaveLength(1);
      expectOwnData(app);

      // Een gewone verversing daarna haalt niets op.
      server.requests = [];
      await wait(HOUR);
      expect(sent("/token")).toHaveLength(1);
      expect(sent("/rest/")).toEqual([]);
    },
  );

  it("een wijziging van zonder verbinding vertrekt één keer, daarna", async () => {
    const app = await startExpired("inlogserver weg");
    await untilLoaded();
    expect(app.lists.createNewList("Nieuw").ok).toBe(true);
    await wait(MINUTE);
    expect(sent("/rest/")).toEqual([]);

    server.state = "ok";
    await wait(3 * MINUTE);

    expect(sent("POST /rest/v1/lists")).toHaveLength(1);
    expect(app.sync.queueLength.value).toBe(0);
  });

  it("weigert de inlogserver de sessie echt: inlogscherm, de wijzigingen blijven staan", async () => {
    const before = await usedBefore();
    before.lists.createNewList("Nieuw");
    vi.setSystemTime(Date.now() + 2 * HOUR);
    server.refuses = true;
    const app = await start();
    await wait(1_000);

    expect(screen()).toBe("inlogscherm");
    expect(app.wasLastSignOutUserInitiated()).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    const queue = localStorage.getItem(`lijstjes:queue:${A}`);
    expect(JSON.parse(queue!)).toHaveLength(1);
  });

  it.each([
    ["geen sessie", () => null],
    ["geen JSON", () => "{"],
    [
      "geen gebruiker",
      () => JSON.stringify({ ...session(A), user: undefined }),
    ],
    ["geen id", () => JSON.stringify({ ...session(A), user: {} })],
    [
      "geen token",
      () => JSON.stringify({ ...session(A), refresh_token: undefined }),
    ],
    ["iets anders", () => JSON.stringify("sessie")],
  ])("%s op het apparaat: inlogscherm", async (_name, make) => {
    await usedBefore();
    const stored = make();
    vi.setSystemTime(Date.now() + 2 * HOUR);
    if (stored === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, stored);
    server.state = "geen verbinding";
    const app = await start();
    await wait(30_000);

    expect(screen()).toBe("inlogscherm");
    expect(app.lists.lists.value).toEqual([]);
  });

  it("de sessie van een ander toont niets van wie hier eerder was", async () => {
    await usedBefore();
    store(B);
    vi.setSystemTime(Date.now() + 2 * HOUR);
    server.state = "geen verbinding";
    const app = await start();
    await untilLoaded();

    expect(app.auth.user.value?.id).toBe(B);
    expect(app.lists.lists.value).toEqual([]);
    expect(app.tasks.tasks.value).toEqual([]);
  });
});

describe("een e-maillink opent de app met een verlopen sessie", () => {
  const link = (type: string) => {
    const { access_token, refresh_token } = session(B, Date.now() + 9 * HOUR);
    window.location.hash = `#access_token=${access_token}&refresh_token=${refresh_token}&type=${type}`;
  };

  it.each([
    ["recovery", "herstel"],
    ["signup", "overzicht"],
  ])("%s: %s, met de sessie uit de link", async (type, expected) => {
    await usedBefore();
    vi.setSystemTime(Date.now() + 2 * HOUR);
    link(type);
    const app = await start();
    await wait(1_000);

    expect(screen()).toBe(expected);
    expect(app.auth.user.value?.id).toBe(B);
    expect(app.auth.justVerified.value).toBe(type === "signup");
    expect(storedId()).toBe(B);
  });

  it.each([
    ["een geldige", 0],
    ["een verlopen", 2 * HOUR],
  ])(
    "zonder verbinding, met %s sessie: de eigen lijsten, de link lukt niet",
    async (_name, later) => {
      await usedBefore();
      vi.setSystemTime(Date.now() + later);
      server.state = "geen verbinding";
      link("recovery");
      const app = await start();
      await wait(MINUTE);

      expectOwnData(app);
      expect(app.auth.recovery.value).toBe(false);
      expect(storedId()).toBe(A);

      // De melding staat alleen op het inlogscherm: lukt verversen, dan is ze weg.
      server.state = "ok";
      await wait(2 * MINUTE);
      expectOwnData(app);
      expect(app.auth.deepLinkProblem.value).toBeNull();
    },
  );

  it.each([
    ["geweigerd", true, "inlogscherm", "recovery"],
    ["ververst", false, "overzicht", null],
  ])(
    "een kapotte link, en de verlopen sessie wordt %s",
    async (_name, refuses, expected, problem) => {
      await usedBefore();
      vi.setSystemTime(Date.now() + 2 * HOUR);
      server.refuses = refuses;
      server.holds = "/token";
      window.location.hash = "#type=recovery";
      const app = await start();
      await untilLoaded();
      expect(screen()).toBe("overzicht");

      server.release();
      await wait(1_000);
      expect(screen()).toBe(expected);
      expect(app.auth.deepLinkProblem.value).toBe(problem);
    },
  );
});

describe("uitloggen (LST-0133)", () => {
  it.each<[string, number, State, number]>([
    ["geldig", 0, "ok", 100],
    ["verlopen", 2 * HOUR, "ok", 100],
    ["geldig", 0, "geen verbinding", 100],
    ["geldig", 0, "inlogserver weg", 100],
    ["geldig", 0, "te druk", 100],
    ["geldig", 0, "hangt", 3_000],
    ["verlopen", 2 * HOUR, "geen verbinding", 3_000],
    ["verlopen", 2 * HOUR, "inlogserver weg", 3_000],
    ["verlopen", 2 * HOUR, "te druk", 3_000],
    ["verlopen", 2 * HOUR, "hangt", 3_000],
  ])(
    "sessie %s (+%d ms), %s: niets van de sessie blijft staan",
    async (_name, later, state, max) => {
      const app = await usedBefore();
      localStorage.setItem("lijstjes:theme", "dark");
      localStorage.setItem(`lijstjes:data:${B}`, "[]");
      vi.setSystemTime(Date.now() + later);
      server.state = state;
      server.requests = [];

      expect(await signOut(app)).toBeLessThanOrEqual(max);

      expect(screen()).toBe("inlogscherm");
      // Alleen van de sessie en van wie uitlogt gaat alles weg.
      expect(Object.keys(localStorage).sort()).toEqual([
        "lijstjes:authlog",
        `lijstjes:data:${B}`,
        "lijstjes:theme",
      ]);
      expect(app.wasLastSignOutUserInitiated()).toBe(true);
      expect(signedOutBy(app)).toEqual(new Set([true]));
      if (state === "ok") expect(sent("/logout?scope=global")).toHaveLength(1);

      // De volgende start, met verbinding.
      server.state = "ok";
      await start();
      await wait(3 * MINUTE);
      expect(screen()).toBe("inlogscherm");
      expect(storedId()).toBeNull();
    },
  );

  it.each([
    ["met een sessie", false],
    ["met een weigering", true],
  ])(
    "een verversing die pas na het uitloggen antwoordt (%s) brengt niemand terug",
    async (_name, refuses) => {
      server.holds = "/token";
      const app = await startExpired("ok");
      await untilLoaded();
      expect(await signOut(app)).toBe(3_000);

      server.refuses = refuses;
      server.release();
      await wait(3 * MINUTE);

      expect(screen()).toBe("inlogscherm");
      expect(storedId()).toBeNull();
      expect(app.wasLastSignOutUserInitiated()).toBe(true);
      expect(signedOutBy(app)).toEqual(new Set([true]));
      expect(sent("/logout")).toEqual([]);

      server.holds = null;
      server.refuses = false;
      await start();
      await wait(3 * MINUTE);
      expect(screen()).toBe("inlogscherm");
    },
  );

  it.each([
    ["dezelfde", "verversen", "a@example.test", A, "/token", 2 * HOUR],
    ["een ander", "verversen", "b@example.test", B, "/token", 2 * HOUR],
    ["dezelfde", "uitloggen", "a@example.test", A, "/logout", 0],
    ["een ander", "uitloggen", "b@example.test", B, "/logout", 0],
  ])(
    "logt %s in terwijl het %s van daarvoor nog wacht, dan blijft die ingelogd",
    async (_who, _what, email, id, held, later) => {
      await usedBefore();
      vi.setSystemTime(Date.now() + later);
      server.holds = held;
      const app = await start();
      await untilLoaded();
      expect(await signOut(app)).toBe(3_000);

      const release = server.release;
      server.holds = null;
      expect(await app.auth.signIn(email, "wachtwoord")).toBe(true);
      const mine = JSON.parse(localStorage.getItem(KEY)!).access_token;
      for (const refuses of [false, true]) {
        server.refuses = refuses;
        release();
        await wait(5 * MINUTE);
      }

      expect(screen()).toBe("overzicht");
      expect(app.auth.user.value?.id).toBe(id);
      expect(JSON.parse(localStorage.getItem(KEY)!).access_token).toBe(mine);
      expect(sent("/logout").filter((r) => r.endsWith(mine))).toEqual([]);

      // Daarna gewoon weer uitloggen, ook op de server.
      server.refuses = false;
      server.requests = [];
      expect(await signOut(app)).toBeLessThanOrEqual(100);
      expect(sent("/logout?scope=global")).toHaveLength(1);
      expect(storedId()).toBeNull();
    },
  );

  it("een verversing die blijft hangen houdt wie daarna inlogt niet op", async () => {
    server.holds = "/token";
    const app = await startExpired("ok");
    await untilLoaded();
    expect(await signOut(app)).toBe(3_000);

    // De oude verbinding hangt nog steeds; een nieuwe werkt.
    server.holds = null;
    expect(await app.auth.signIn("b@example.test", "wachtwoord")).toBe(true);
    await wait(5_000);

    expect(app.sync.status.value).toBe("synced");
    expect(app.lists.lists.value.map((list) => list.id)).toEqual([LIST]);
    expect(app.auth.user.value?.id).toBe(B);
  });

  it("twee keer tikken logt één keer uit", async () => {
    const app = await usedBefore();
    server.state = "hangt";
    void app.auth.signOut();
    await wait(1_000);
    expect(await signOut(app)).toBeLessThanOrEqual(2_000);

    server.state = "ok";
    await app.auth.signIn("b@example.test", "wachtwoord");
    await wait(MINUTE);
    expect(app.auth.user.value?.id).toBe(B);
    expect(sent("/logout")).toHaveLength(1);
  });

  it.each<State>(["ok", "geen verbinding"])(
    "%s: werkt de opslag niet meer, dan toch het inlogscherm",
    async (state) => {
      const app = await usedBefore();
      server.state = state;
      for (const method of ["getItem", "setItem", "removeItem"] as const)
        vi.spyOn(Storage.prototype, method).mockImplementation(() => {
          throw new DOMException("geblokkeerd", "SecurityError");
        });

      expect(await signOut(app)).toBeLessThanOrEqual(3_000);
      await wait(MINUTE);

      expect(app.auth.user.value).toBeNull();
      expect(screen()).toBe("inlogscherm");
    },
  );

  it("werkte de opslag nooit, dan inloggen en uitloggen zonder", async () => {
    for (const method of ["getItem", "setItem", "removeItem"] as const)
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new DOMException("geblokkeerd", "SecurityError");
      });
    vi.resetModules();
    const { supabase, storedUser, endSession } = await import("./lib/supabase");
    await supabase!.auth.signInWithPassword({ email: "a@x", password: "x" });
    expect(storedUser()?.id).toBe(A);

    server.state = "geen verbinding";
    expect(await endSession()).toBe(true);
    expect(storedUser()).toBeNull();
    expect((await supabase!.auth.getSession()).data.session).toBeNull();
  });
});
