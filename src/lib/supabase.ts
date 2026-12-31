import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

// `import.meta.env` bestaat niet in Node-omgevingen (bv. tests). De guard
// houdt `src/lib/supabase.ts` veilig voor zowel Vite als Node.
const env = import.meta.env ?? {};

const supabaseUrl: string | undefined = env.VITE_SUPABASE_URL;
const supabaseAnonKey: string | undefined = env.VITE_SUPABASE_ANON_KEY;

/** `false` wanneer de env-variabelen ontbreken; de app toont dan een melding i.p.v. te crashen. */
export const isSupabaseConfigured: boolean = Boolean(
  supabaseUrl && supabaseAnonKey,
);

/**
 * De `fetch` van de client: zonder de eigen sessie van de gebruiker vertrekt er
 * niets naar de database (LST-0130, AGENTS.md §7.3). Lukt verversen even niet,
 * dan stuurt supabase-js het request anders toch, met alleen de publieke sleutel
 * en zonder dat te melden; een update raakt dan niets en een pull komt leeg
 * terug, allebei zonder fout. Een `TypeError`, zoals bij een weggevallen
 * verbinding: tijdelijk, dus de wijziging blijft staan en gaat later alsnog.
 * Alleen de inlogserver werkt zonder sessie. Lukt lezen van de URL of de headers
 * niet, dan gooit dat ook en vertrekt er niets.
 */
export const fetchWithSession: typeof fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input));
  const loginServer = new URL("/auth/v1/", supabaseUrl);
  if (!url.href.startsWith(loginServer.href)) {
    // Net als `fetch` zelf: headers in `init` vervangen die van het request.
    const headers = new Headers(init?.headers ?? request?.headers);
    const token = headers.get("Authorization")?.replace(/^Bearer\s*/i, "");
    if (!token || token === supabaseAnonKey) {
      throw new TypeError("Failed to fetch: no session");
    }
  }
  return fetch(input, init);
};

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl, supabaseAnonKey, {
      auth: {
        // De app handelt de deep-link/herstel-hash zelf af in `useDeepLink`
        // (AGENTS.md §8.11). Zo is er één plek die de tokens leest en blijft de
        // webvariant in `npm run dev` deterministisch.
        detectSessionInUrl: false,
      },
      global: { fetch: fetchWithSession },
    })
  : null;
