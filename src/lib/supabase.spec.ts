import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Wat er met en zonder sessie vertrekt (LST-0130); `fetch` is nep. */

const { URL_BASE, KEY, sent, server } = vi.hoisted(() => {
  const URL_BASE = "https://nep.example";
  const KEY = "sb_publishable_nep";
  vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", KEY);
  const sent: Array<{ url: string; init: RequestInit | undefined }> = [];
  const server = { answer: () => new Response("{}") };
  // Anders horen de clients elkaar, als waren het tabbladen.
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    sent.push({ url: input instanceof Request ? input.url : input, init });
    return server.answer();
  });
  return { URL_BASE, KEY, sent, server };
});

import { createClient } from "@supabase/supabase-js";
import { fetchWithSession, supabase } from "./supabase";

const REST = `${URL_BASE}/rest/v1/lists`;
const auth = supabase!.auth;
const paths = () => sent.map(({ url }) => new URL(url).pathname);

beforeEach(() => {
  sent.length = 0;
  server.answer = () => new Response("{}");
  localStorage.clear();
});

/** De module opnieuw, zoals bij een start met deze instellingen. */
const load = async (url = URL_BASE, key = KEY) => {
  vi.stubEnv("VITE_SUPABASE_URL", url);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", key);
  vi.resetModules();
  return import("./supabase");
};

afterEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", KEY);
});

describe("fetchWithSession", () => {
  const own = { Authorization: "Bearer eigen" };
  const key = { Authorization: `Bearer ${KEY}` };

  it.each<[string, RequestInfo, RequestInit | undefined]>([
    ["een object", REST, { headers: own }],
    ["Headers", REST, { headers: new Headers(own) }],
    ["een Request", new Request(REST, { headers: own }), undefined],
    [
      "init boven Request",
      new Request(REST, { headers: key }),
      { headers: own },
    ],
  ])(
    "met de eigen sessie in %s: vertrekt ongewijzigd",
    async (_n, input, init) => {
      await fetchWithSession(input, init);
      expect(sent).toEqual([{ url: REST, init }]);
    },
  );

  it.each<[string, RequestInfo, RequestInit | undefined]>([
    ["de sleutel in een object", REST, { headers: key }],
    ["de sleutel in Headers", REST, { headers: new Headers(key) }],
    [
      "de sleutel in een Request",
      new Request(REST, { headers: key }),
      undefined,
    ],
    [
      "init boven Request",
      new Request(REST, { headers: own }),
      { headers: key },
    ],
    ["geen headers", REST, undefined],
    ["een lege Authorization", REST, { headers: { Authorization: "Bearer " } }],
    ["onleesbare headers", REST, { headers: { "geen geldige naam": "x" } }],
    ["een onleesbare URL", "/rest/v1/lists", { headers: own }],
    ["auth verderop in het pad", `${REST}/auth/v1/token`, { headers: key }],
    [
      "een omweg via auth",
      `${URL_BASE}/auth/v1/../../rest/v1/lists`,
      undefined,
    ],
    ["een andere server", "https://ander.example/auth/v1/token", undefined],
  ])("%s: vertrekt niet", async (_name, input, init) => {
    await expect(fetchWithSession(input, init)).rejects.toThrow(TypeError);
    expect(sent).toEqual([]);
  });

  it("geeft het afbreeksignaal door", async () => {
    const { signal } = new AbortController();
    await fetchWithSession(REST, { headers: own, signal });
    expect(sent[0]?.init?.signal).toBe(signal);
  });
});

describe("komt het antwoord van de database? (LST-0135, LST-0136)", () => {
  const own = { Authorization: "Bearer eigen" };
  const ROWS = `${URL_BASE}/rest/v1/lists?select=id&limit=1`;
  const text =
    (status: number, body: string | null, range = "") =>
    () =>
      new Response(body, { status, headers: { "content-range": range } });
  const ROW = text(200, '{"id":"a"}');
  const NO_ROW = text(406, '{"code":"PGRST116","message":"0 rows"}');
  const send = (method: string, init: RequestInit = {}) =>
    fetchWithSession(REST, { method, headers: own, ...init });
  /** Eerst dit antwoord, daarna dat op de vraag of de database er is. */
  const first = (answer: () => Response, then: () => Response) => {
    server.answer = () => (sent.length === 1 ? answer() : then());
  };

  it.each<[string, string, () => Response]>([
    ["een nieuwe rij", "POST", text(201, null)],
    ["een update", "PATCH", text(204, null)],
    ["een lege lijst met een totaal", "GET", text(200, "[]", "*/0")],
    ["rijen zonder totaal", "GET", text(200, "[{}]", "0-0/*")],
    ["een deel van de rijen", "GET", text(206, "[{}]")],
    ["een ontbrekende tabel", "GET", text(404, '{"code":"PGRST205"}')],
    ["een ontbrekende functie", "POST", text(404, '{"code":"PGRST202"}')],
    ["geen toegang", "POST", text(403, '{"code":"42501"}')],
    ["een dubbele rij", "POST", text(409, '{"code":"23505"}')],
    ["een webpagina", "GET", text(404, "<html></html>")],
    ["een storing", "PATCH", text(503, null)],
  ])("%s: ongewijzigd, zonder vraag", async (_name, method, answer) => {
    server.answer = answer;
    const expected = answer();
    const received = await send(method);
    expect(received.status).toBe(expected.status);
    expect(await received.text()).toBe(await expected.text());
    expect(sent).toHaveLength(1);
  });

  it.each<[string, string, () => Response]>([
    ["een lege 404", "PATCH", text(404, "")],
    ["een lege 404", "GET", text(404, "")],
    ["een 404 met een lijst", "POST", text(404, "[]")],
    ["een lege 200", "GET", text(200, "")],
    ["een 404 met null", "PATCH", text(404, "null")],
    ["een 500 met null", "PATCH", text(500, "null")],
    ["een 500 met 0", "POST", text(500, "0")],
    ["een 403 met false", "DELETE", text(403, "false")],
    ["een 400 met een lege tekst", "POST", text(400, '""')],
  ])("%s op %s: een fout, zonder vraag", async (_name, method, answer) => {
    server.answer = answer;
    await expect(send(method)).rejects.toThrow(TypeError);
    expect(sent).toHaveLength(1);
  });

  it("een lege 200 op een wijziging: vraagt het één keer, met dezelfde sessie", async () => {
    first(text(200, ""), ROW);
    const { signal } = new AbortController();
    expect((await send("POST", { signal })).status).toBe(200);
    expect(sent).toHaveLength(2);
    expect(String(sent[1]!.url)).toBe(ROWS);
    expect(sent[1]!.init).toMatchObject({
      headers: {
        ...own,
        apikey: KEY,
        Accept: "application/vnd.pgrst.object+json",
      },
      signal,
    });
  });

  it.each<[string, string, () => Response]>([
    ["een lege 200", "POST", text(200, "")],
    ["een functie van vóór PostgREST 10", "POST", text(200, "null")],
    ["andere JSON", "PATCH", text(200, '{"ok":true}')],
    ["een 201 met inhoud", "POST", text(201, '{"ok":true}')],
    ["een lege lijst zonder totaal", "GET", text(200, "[]")],
    ["een lege lijst met een onbekend totaal", "GET", text(200, "[]", "*/*")],
  ])(
    "%s op %s: ongewijzigd als de database er is, met of zonder rij",
    async (_name, method, answer) => {
      for (const then of [ROW, NO_ROW]) {
        sent.length = 0;
        first(answer, then);
        const received = await send(method);
        expect(await received.text()).toBe(await answer().text());
        expect(sent).toHaveLength(2);
      }
    },
  );

  it.each<[string, () => Response]>([
    ["ook leeg", text(200, "")],
    ["een webpagina", text(200, "<html></html>")],
    ["een object zonder id", text(200, '{"ok":true}')],
    ["een lege lijst", text(200, "[]")],
    ["null", text(200, "null")],
    ["een 406 zonder foutcode", text(406, "{}")],
    ["een 406 met een webpagina", text(406, "<html></html>")],
    ["een storing met een foutcode", text(503, '{"code":"PGRST001"}')],
  ])("het antwoord op de vraag is %s: een fout", async (_name, then) => {
    for (const [method, body] of [
      ["POST", ""],
      ["GET", "[]"],
    ] as const) {
      sent.length = 0;
      first(text(200, body), then);
      await expect(send(method)).rejects.toThrow(TypeError);
      expect(sent).toHaveLength(2);
    }
  });

  it("afgebroken tijdens de vraag blijft afgebroken", async () => {
    first(text(200, ""), () => {
      throw new DOMException("weg", "AbortError");
    });
    await expect(send("POST")).rejects.toThrow(DOMException);
  });
});

describe("de inlogserver zonder sessie", () => {
  const email = "nep@example.test";

  it.each<[string, string, () => Promise<unknown>]>([
    [
      "inloggen",
      "token",
      () => auth.signInWithPassword({ email, password: "x" }),
    ],
    ["registreren", "signup", () => auth.signUp({ email, password: "x" })],
    ["bevestiging", "resend", () => auth.resend({ type: "signup", email })],
    ["wachtwoord", "recover", () => auth.resetPasswordForEmail(email)],
    ["verversen", "token", () => auth.refreshSession({ refresh_token: "r" })],
  ])("%s vertrekt gewoon", async (_name, path, call) => {
    await call();
    expect(paths()).toEqual([`/auth/v1/${path}`]);
  });
});

describe("andere instellingen", () => {
  it.each([
    ["een pad", `${URL_BASE}/pad`, KEY, "/pad"],
    ["een pad met een /", `${URL_BASE}/pad/`, KEY, "/pad"],
    ["een / aan het eind", `${URL_BASE}/`, KEY, ""],
    ["een regeleinde", `${URL_BASE}\n`, `${KEY}\n`, ""],
  ])(
    "%s: inloggen vertrekt, een request zonder sessie niet",
    async (_name, url, key, path) => {
      const client = (await load(url, key)).supabase!;
      const { error } = await client.from("lists").update({ title: "x" });
      expect(error?.message).toContain("no session");
      await client.auth.resetPasswordForEmail("nep@example.test");
      expect(paths()).toEqual([`${path}/auth/v1/recover`]);
    },
  );
});

const json = (status: number, body: unknown) => () =>
  new Response(JSON.stringify(body), { status });

const session = (seconds = 3600) => ({
  access_token: `${btoa('{"alg":"HS256"}')}.${btoa('{"exp":9999999999}')}.c2ln`,
  refresh_token: "ververs",
  token_type: "bearer",
  expires_in: seconds,
  expires_at: Math.floor(Date.now() / 1000) + seconds,
  user: { id: "gebruiker", email: "nep@example.test" },
});

/**
 * De app leest en wist de sessie van supabase-js rechtstreeks. Verandert een
 * update de sleutel of de vorm, dan is iedereen na die update uitgelogd: dan
 * faalt dit.
 */
describe("de sessie van supabase-js op dit apparaat (LST-0132, LST-0133)", () => {
  it.each([
    ["gewoon", URL_BASE],
    ["een / aan het eind", `${URL_BASE}/`],
    ["een regeleinde", `${URL_BASE}\n`],
    ["een pad", `${URL_BASE}/pad`],
    ["een eigen domein", "https://api.lijstjes.example.test"],
    ["een poort", "http://localhost:54321"],
    ["een IP-adres", "http://127.0.0.1:54321"],
    ["hoofdletters", "https://NEP.example"],
  ])(
    "%s: een client zonder eigen sleutel bewaart haar op dezelfde plek",
    async (_name, url) => {
      server.answer = json(200, session());
      const options = { detectSessionInUrl: false, autoRefreshToken: false };
      const before = createClient(url, KEY, { auth: options });
      await before.auth.signInWithPassword({
        email: "a@x.test",
        password: "x",
      });
      expect(localStorage).toHaveLength(1);

      const app = await load(url);
      expect(app.storedUser()?.id).toBe("gebruiker");
      const { data } = await app.supabase!.auth.getSession();
      expect(data.session?.refresh_token).toBe("ververs");

      server.answer = () => new Response(null, { status: 503 });
      expect(await app.endSession()).toBe(true);
      expect(localStorage).toHaveLength(0);
    },
  );

  it("wissen neemt alles van de sessie mee, en niets anders", async () => {
    const keep = [
      "lijstjes:theme",
      "sb-ander-auth-token",
      "sb-nep-auth-token2",
    ];
    const app = await load();
    for (const key of [
      ...keep,
      "sb-nep-auth-token-user",
      "sb-nep-auth-token-code-verifier",
      "sb-nep-auth-token-flows-code-verifier",
      "sb-nep-auth-token-flow-1-code-verifier",
    ])
      localStorage.setItem(key, "x");
    localStorage.setItem("sb-nep-auth-token", JSON.stringify(session()));
    server.answer = () => new Response(null, { status: 503 });

    expect(await app.endSession()).toBe(true);
    expect(Object.keys(localStorage).sort()).toEqual(keep.sort());
  });
});

describe("een geweigerde verversing (LST-0134)", () => {
  const html = (status: number) => () =>
    new Response("<html>Log in op de wifi</html>", { status });
  const body = (start: (c: ReadableStreamDefaultController) => void) => () =>
    new Response(new ReadableStream({ start }), { status: 400 });

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  /** Start met een verlopen sessie en laat verversen 40 s proberen. */
  async function renew(answer: () => Response) {
    localStorage.setItem("sb-nep-auth-token", JSON.stringify(session(-3600)));
    server.answer = answer;
    const app = await load();
    void app.supabase!.auth.getSession();
    await vi.advanceTimersByTimeAsync(40_000);
    return app;
  }

  const refusal = { error_code: "refresh_token_not_found", message: "Weg" };

  it.each<[string, () => Response]>([
    ["408", json(408, refusal)],
    ["409", json(409, refusal)],
    ["425", json(425, refusal)],
    ["429", json(429, refusal)],
    ["500", json(500, refusal)],
    ["507", json(507, refusal)],
    ["400 met een webpagina", html(400)],
    ["403 met een webpagina", html(403)],
    ["404 met een webpagina", html(404)],
    ["511 met een webpagina", html(511)],
    ["200 met een webpagina", html(200)],
    ["400 zonder inhoud", () => new Response(null, { status: 400 })],
    ["400 met alleen tekst", json(400, "Bad Request")],
    ["400 die afbreekt", body((c) => c.error(new TypeError("weg")))],
    ["400 waarvan de inhoud nooit komt", body(() => {})],
  ])("%s: de sessie blijft staan", async (_name, answer) => {
    const app = await renew(answer);

    expect(paths()).toContain("/auth/v1/token");
    expect(app.storedUser()?.id).toBe("gebruiker");
  });

  it.each([400, 401, 403, 404, 422])(
    "%d van de inlogserver zelf beëindigt de sessie",
    async (status) => {
      const app = await renew(json(status, refusal));
      expect(app.storedUser()).toBeNull();
      expect(paths()).toEqual(["/auth/v1/token"]);

      // supabase-js kan het antwoord nog lezen.
      const url = `${URL_BASE}/auth/v1/token?grant_type=refresh_token`;
      const answer = await fetchWithSession(url);
      expect(await answer.json()).toEqual(refusal);
    },
  );

  it("inloggen met een wachtwoord houdt zijn eigen antwoord", async () => {
    const answer = json(429, {
      error_code: "over_request_rate_limit",
      message: "x",
    });
    server.answer = answer;
    const { error } = await auth.signInWithPassword({
      email: "nep@example.test",
      password: "x",
    });
    expect(error).toMatchObject({
      status: 429,
      code: "over_request_rate_limit",
    });
  });

  it("geeft het afbreeksignaal door", async () => {
    const { signal } = new AbortController();
    const url = `${URL_BASE}/auth/v1/token?grant_type=refresh_token`;
    await fetchWithSession(url, { signal });
    expect(sent[0]?.init?.signal).toBe(signal);
  });
});
