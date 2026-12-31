import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Wat er met en zonder sessie vertrekt (LST-0130); `fetch` is nep. */

const { URL_BASE, KEY, sent } = vi.hoisted(() => {
  const URL_BASE = "https://nep.example";
  const KEY = "sb_publishable_nep";
  vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", KEY);
  const sent: Array<{ url: string; init: RequestInit | undefined }> = [];
  vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
    sent.push({ url: input instanceof Request ? input.url : input, init });
    return new Response("{}");
  });
  return { URL_BASE, KEY, sent };
});

import { fetchWithSession, supabase } from "./supabase";

const REST = `${URL_BASE}/rest/v1/lists`;
const auth = supabase!.auth;
const paths = () => sent.map(({ url }) => new URL(url).pathname);

beforeEach(() => {
  sent.length = 0;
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
  const load = async (url: string, key: string) => {
    vi.stubEnv("VITE_SUPABASE_URL", url);
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", key);
    vi.resetModules();
    return (await import("./supabase")).supabase!;
  };

  afterEach(() => {
    vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", KEY);
  });

  it.each([
    ["een pad", `${URL_BASE}/pad`, KEY, "/pad"],
    ["een pad met een /", `${URL_BASE}/pad/`, KEY, "/pad"],
    ["een / aan het eind", `${URL_BASE}/`, KEY, ""],
    ["een regeleinde", `${URL_BASE}\n`, `${KEY}\n`, ""],
  ])(
    "%s: inloggen vertrekt, een request zonder sessie niet",
    async (_name, url, key, path) => {
      const client = await load(url, key);
      const { error } = await client.from("lists").update({ title: "x" });
      expect(error?.message).toContain("no session");
      await client.auth.resetPasswordForEmail("nep@example.test");
      expect(paths()).toEqual([`${path}/auth/v1/recover`]);
    },
  );
});
