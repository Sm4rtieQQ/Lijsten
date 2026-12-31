import {
  createClient,
  type SupabaseClient,
  type User,
} from "@supabase/supabase-js";

import type { Database } from "./database.types";
import { browserStorage } from "./storage";

// `import.meta.env` bestaat niet in Node-omgevingen (bv. tests). De guard
// houdt `src/lib/supabase.ts` veilig voor zowel Vite als Node.
const env = import.meta.env ?? {};

// Zonder spaties of regeleinde eromheen: headers laten die ook weg, en
// `fetchWithSession` moet de sleutel daarin herkennen.
const supabaseUrl: string | undefined = env.VITE_SUPABASE_URL?.trim();
const supabaseAnonKey: string | undefined = env.VITE_SUPABASE_ANON_KEY?.trim();

/** `false` wanneer de env-variabelen ontbreken; de app toont dan een melding i.p.v. te crashen. */
export const isSupabaseConfigured: boolean = Boolean(
  supabaseUrl && supabaseAnonKey,
);

/**
 * Waar supabase-js de sessie bewaart: dezelfde sleutel die het zelf ook maakt,
 * anders is iedereen na een update uitgelogd. De app geeft sleutel en opslag
 * zelf mee, want zij leest en wist de sessie soms rechtstreeks (`storedUser`,
 * `endSession`): elke functie van supabase-js wacht eerst op het verversen, en
 * dat duurt zonder inlogserver zo'n 25 s (LST-0132, LST-0133).
 */
const sessionKey: string = isSupabaseConfigured
  ? `sb-${new URL(supabaseUrl!).hostname.split(".")[0]}-auth-token`
  : "";

/** Net als supabase-js: zonder werkende opslag alleen in het geheugen. */
function openSessionStore() {
  try {
    localStorage.setItem(`${sessionKey}-test`, "");
    localStorage.removeItem(`${sessionKey}-test`);
    return { ...browserStorage, keys: () => Object.keys(localStorage) };
  } catch {
    const memory = new Map<string, string>();
    return {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => void memory.set(key, value),
      removeItem: (key: string) => void memory.delete(key),
      keys: () => [...memory.keys()],
    };
  }
}
const sessionStore = openSessionStore();

/** Van wie de sessie op dit apparaat is, ook als ze verlopen is. `null`: geen, of onleesbaar. */
export function storedUser(): User | null {
  try {
    const session = JSON.parse(sessionStore.getItem(sessionKey) ?? "null");
    const complete =
      session?.access_token && session.refresh_token && session.expires_at;
    return complete && typeof session.user?.id === "string"
      ? session.user
      : null;
  } catch {
    return null;
  }
}

/** Zo lang wacht uitloggen hooguit op de inlogserver. */
export const SIGN_OUT_MAX_MS = 3_000;
/** Geldt voor elk uitlogverzoek; afgebroken zodra uitloggen klaar is. */
let logoutSignal: AbortSignal | undefined;
/** Laat de verversingen die nog lopen los; `endSession` roept ze aan. */
const renewals = new Set<() => void>();
let ending: Promise<boolean> | null = null;

/**
 * Beëindigt de sessie, op de inlogserver en op dit apparaat (LST-0133). Hier is
 * ze daarna altijd weg: supabase-js laat haar staan als de server niet
 * antwoordt, en dan is de volgende start weer ingelogd. Een verversing die nog
 * loopt, schrijft haar niet terug: supabase-js gooit het antwoord weg als de
 * opslag intussen leeg is. Een uitlogverzoek dat nog wacht vertrekt daarna niet
 * meer, anders raakt het wie er intussen inlogde. Een verversing die op dat
 * moment op antwoord wacht wordt losgelaten, anders synchroniseert wie daarna
 * inlogt niet zolang ze hangt. `true`: de app moest de sessie zelf wissen.
 * Reject nooit.
 */
export function endSession(): Promise<boolean> {
  ending ??= signOutWithin(SIGN_OUT_MAX_MS).finally(() => (ending = null));
  return ending;
}

async function signOutWithin(ms: number): Promise<boolean> {
  const limit = new AbortController();
  logoutSignal = limit.signal;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      supabase?.auth.signOut(),
      new Promise((resolve) => (timer = setTimeout(resolve, ms))),
    ]);
  } catch {
    // Wat er ook misging: hieronder gaat de sessie van het apparaat.
  }
  clearTimeout(timer);
  limit.abort();
  const cleared = clearStoredSession();
  renewals.forEach((letGo) => letGo());
  return cleared;
}

/** Alles wat supabase-js bij de sessie bewaart begint met dezelfde sleutel. */
function clearStoredSession(): boolean {
  try {
    const left = sessionStore
      .keys()
      .filter((key) => key === sessionKey || key.startsWith(`${sessionKey}-`));
    left.forEach((key) => sessionStore.removeItem(key));
    return left.includes(sessionKey);
  } catch {
    return false;
  }
}

/**
 * Fouten van de client die vanzelf overgaan: te traag, tegelijk met een andere
 * verversing, te vroeg, te vaak.
 */
const TEMPORARY = [408, 409, 425, 429];

/**
 * Weigert de inlogserver de sessie echt (LST-0134)? Alleen een 4xx in JSON, op
 * de tijdelijke na. supabase-js beëindigt de sessie ook bij een 429 of bij een
 * webpagina van een wifi-netwerk; die gelden hier als storing (503), en dan
 * probeert het later opnieuw. Leest een kopie: supabase-js leest het antwoord zelf.
 */
async function isRefusal(answer: Response): Promise<boolean> {
  const { status } = answer;
  if (status < 400 || status > 499 || TEMPORARY.includes(status)) return false;
  try {
    const body: unknown = await answer.clone().json();
    return typeof body === "object" && body !== null;
  } catch {
    return false;
  }
}

/** Is dit een lijst in JSON, ook een lege? */
function isRows(body: string): boolean {
  try {
    return Array.isArray(JSON.parse(body));
  } catch {
    return false;
  }
}

/**
 * Komt dit antwoord van de database (LST-0135)? supabase-js meldt een 404 zonder
 * inhoud of met een lijst, en elk ander succes zonder inhoud, als gelukt. De
 * database geeft bij een 404 altijd een object, en op een pull altijd een lijst.
 * Een geslaagde wijziging is een lege 201 of 204; bij een andere lege 2xx is het
 * niet zeker, en dan beslist `ask`. Leest een kopie, net als `isRefusal`.
 */
async function isFromDatabase(
  answer: Response,
  ask: (() => Promise<Response>) | null,
): Promise<boolean> {
  const { ok, status } = answer;
  if (ok ? status === 201 || status === 204 : status !== 404) return true;
  const body = await answer.clone().text();
  if (!ok) return body !== "" && !isRows(body);
  if (body !== "") return true;
  const check = await ask?.();
  return check?.ok === true && isRows(await check.text());
}

/**
 * De `fetch` van de client: zonder de eigen sessie van de gebruiker vertrekt er
 * niets naar de database (LST-0130, AGENTS.md §7.3). Lukt verversen even niet,
 * dan stuurt supabase-js het request anders toch, met alleen de publieke sleutel
 * en zonder dat te melden; een update raakt dan niets en een pull komt leeg
 * terug, allebei zonder fout. Een `TypeError`, zoals bij een weggevallen
 * verbinding: tijdelijk, dus de wijziging blijft staan en gaat later alsnog.
 * Alleen de inlogserver werkt zonder sessie. Lukt lezen van de URL of de headers
 * niet, dan gooit dat ook en vertrekt er niets. Een antwoord dat niet van de
 * database komt, geeft dezelfde fout (LST-0135).
 */
export const fetchWithSession: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input));
  // Zoals supabase-js: een pad in de URL van het project blijft staan.
  const project = supabaseUrl?.replace(/\/?$/, "/");
  const loginServer = new URL("auth/v1/", project);
  if (!url.href.startsWith(loginServer.href)) {
    // Net als `fetch` zelf: headers in `init` vervangen die van het request.
    const headers = new Headers(init?.headers ?? request?.headers);
    const own = headers.get("Authorization");
    const token = own?.replace(/^Bearer\s*/i, "");
    if (!own || !token || token === supabaseAnonKey) {
      throw new TypeError("Failed to fetch: no session");
    }
    const answer = await fetch(input, init);
    // Rechtstreeks met `fetch`: één keer vragen, nooit in een kring.
    const ask = () =>
      fetch(new URL("rest/v1/lists?select=id&limit=1", project), {
        headers: { apikey: supabaseAnonKey ?? "", Authorization: own },
        signal: init?.signal ?? request?.signal ?? null,
        cache: "no-store",
      });
    const pull = (init?.method ?? request?.method ?? "GET") === "GET";
    if (await isFromDatabase(answer, pull ? null : ask)) return answer;
    throw new TypeError("Failed to fetch: not from the database");
  }
  if (url.pathname === `${loginServer.pathname}logout`) {
    return fetch(input, { ...init, signal: logoutSignal ?? null });
  }
  if (
    url.pathname === `${loginServer.pathname}token` &&
    url.searchParams.get("grant_type") === "refresh_token"
  ) {
    return renew(() => fetch(input, init));
  }
  return fetch(input, init);
};

/** Verstuurt een verversing; na uitloggen telt haar antwoord niet meer. */
async function renew(send: () => Promise<Response>): Promise<Response> {
  let letGo = () => {};
  const signedOut = new Promise<Response>((resolve) => {
    letGo = () => resolve(new Response("{}", { status: 400 }));
  });
  renewals.add(letGo);
  const answered = send().then(async (answer) =>
    answer.ok || (await isRefusal(answer))
      ? answer
      : new Response(null, { status: 503 }),
  );
  try {
    return await Promise.race([answered, signedOut]);
  } finally {
    renewals.delete(letGo);
  }
}

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        // De app handelt de deep-link/herstel-hash zelf af in `useDeepLink`
        // (AGENTS.md §8.11). Zo is er één plek die de tokens leest en blijft de
        // webvariant in `npm run dev` deterministisch.
        detectSessionInUrl: false,
        storageKey: sessionKey,
        storage: sessionStore,
      },
      global: { fetch: fetchWithSession },
    })
  : null;
