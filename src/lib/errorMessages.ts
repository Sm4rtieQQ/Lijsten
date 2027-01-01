/**
 * Fout -> leesbare Nederlandse tekst (AGENTS.md §7.5).
 *
 * Regel: een `TypeError`, stack trace of Engelse databasefout mag nooit
 * zichtbaar zijn voor de gebruiker. Onbekende fouten vallen daarom altijd terug
 * op een vaste, generieke Nederlandse tekst.
 */

/** Vangwoorden waarmee we herkennen welke NL-tekst een fout verdient. */
type Rule = {
  /**
   * Vergelijking is case-insensitive (de tekst is lowercase). Een string
   * matcht overal in de tekst; een RegExp voor een code of een los woord.
   */
  test: readonly (string | RegExp)[];
  message: string;
};

/** Melding wanneer het e-mailadres nog niet bevestigd is (open registratie). */
export const EMAIL_NOT_CONFIRMED =
  "Je e-mailadres is nog niet bevestigd. Vraag een nieuwe verificatielink aan of klik op de link in je mail.";

/** Nog niet herkende netwerkfout (offline/onderbreking). */
export const NETWORK_ERROR =
  "Geen verbinding met de server. Probeer het opnieuw.";

/** Request is afgebroken of je ging de timeout voorbij. */
export const CONNECTION_DROPPED =
  "De verbinding viel weg. Probeer het opnieuw.";

/** RLS of een andere permissie weigerde de query. */
export const ACCESS_DENIED = "Geen toegang tot deze gegevens.";

/**
 * De server weigert de waarde zelf (Postgres `22P02`, bv. een id dat geen UUID
 * is, LST-0054).
 */
export const INVALID_DATA = "De server kon deze wijziging niet verwerken.";

/** Een entiteit bestaat al (unique-constraint). */
export const DUPLICATE_ERROR = "Dit item bestaat al.";

/** Vangnet voor onbekende synchronisatiefouten (AGENTS.md §7.5). */
export const SYNC_GENERIC_ERROR =
  "Synchronisatie mislukt. Probeer het opnieuw.";

/** Registreren staat in Supabase bewust uit (§7.6). */
export const SIGNUP_DISABLED =
  "Nieuwe accounts aanmaken is op dit moment niet mogelijk.";

/**
 * Een e-maillink (herstel of bevestiging) die niet meer werkt. Nooit de ruwe
 * Supabase-fout tonen (§7.5, §8.11).
 */
export const LINK_EXPIRED =
  "Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.";

/** Vangnet voor onbekende auth-fouten (past beter dan de sync-tekst). */
export const AUTH_GENERIC_ERROR = "Er ging iets mis. Probeer het opnieuw.";

/**
 * De opslag van het apparaat is vol, dus de wijziging is niet bewaard (§7.5).
 * Onder het veld waarin de gebruiker typte, anders in de rode balk.
 */
export const STORAGE_FULL =
  "Opslag op dit apparaat is vol. Je wijziging is niet bewaard.";

/** Netwerk/transportfouten tijdens de sync. */
const NETWORK_RULES: readonly Rule[] = [
  {
    test: [
      "failed to fetch",
      "networkerror",
      "network request failed",
      "fetch failed",
      "load failed",
      "typeerror",
    ],
    message: NETWORK_ERROR,
  },
  {
    test: ["abort", "aborted", "timeout", "timed out", "request timeout"],
    message: CONNECTION_DROPPED,
  },
];

/** RLS/permissie-fouten (de tweede beveiligingslaag moet stil blijven). */
const PERMISSION_RULES: readonly Rule[] = [
  {
    test: [
      "permission denied",
      "permission",
      "row-level security",
      // Code en los woord: "urls" in een melding is geen RLS-fout (S5).
      /\b42501\b/,
      /\brls\b/,
      "forbidden",
      "not permitted",
      "new row violates",
    ],
    message: ACCESS_DENIED,
  },
];

/** Duplicaat/unique-constraint. */
const DUPLICATE_RULES: readonly Rule[] = [
  {
    test: [
      "duplicate key",
      "duplicate entry",
      "duplicate",
      "unique constraint",
      "already exists",
      "23505",
    ],
    message: DUPLICATE_ERROR,
  },
];

/** Ongeldige invoer volgens Postgres (de code, ook zonder tekst). */
const INVALID_DATA_RULES: readonly Rule[] = [
  { test: [/\b22p02\b/], message: INVALID_DATA },
];

const SYNC_RULES: readonly Rule[] = [
  ...NETWORK_RULES,
  ...PERMISSION_RULES,
  ...DUPLICATE_RULES,
  ...INVALID_DATA_RULES,
];

const AUTH_RULES: readonly Rule[] = [
  {
    test: ["email not confirmed", "email_not_confirmed", "not confirmed"],
    message: EMAIL_NOT_CONFIRMED,
  },
  {
    test: ["invalid login credentials"],
    message: "De inloggegevens zijn onjuist.",
  },
  {
    test: [
      "user_already_exists",
      "already registered",
      "already been registered",
    ],
    message: "Er bestaat al een account met dit e-mailadres.",
  },
  {
    // "Allow new users to sign up" staat bewust UIT (§7.6).
    test: ["signup_disabled", "signups not allowed"],
    message: SIGNUP_DISABLED,
  },
  {
    test: [
      "password should be at least",
      "password is too short",
      "weak password",
    ],
    message: "Kies een wachtwoord van minimaal 6 tekens.",
  },
  {
    test: ["unable to validate email", "invalid email"],
    message: "Vul een geldig e-mailadres in.",
  },
  {
    test: [
      "email rate limit",
      "rate limit",
      "too many requests",
      "security purposes",
      "over_email_send_rate_limit",
    ],
    message: "Er zijn te veel verzoeken verstuurd. Probeer het later opnieuw.",
  },
  {
    test: ["expired", "token has expired"],
    message: "Deze link is ongeldig of verlopen.",
  },
];

/**
 * Map een willekeurige fout naar leesbare NL-tekst voor de **sync-laag**
 * (AGENTS.md §7.5, fase D4).
 *
 * Let op: `err.message` van een onbekend type wordt nooit direct getoond; het
 * wordt alleen gebruikt om een bekende situatie te herkennen.
 */
export function toUserFacingError(error: unknown): string {
  // Een TypeError is vrijwel altijd een netwerkfout ('Failed to fetch') die
  // postgrest-js gooit als de verbinding wegvalt — ook zonder tekst-match.
  if (error instanceof TypeError) return NETWORK_ERROR;

  const text = extractMessage(error).toLowerCase();
  if (!text) return SYNC_GENERIC_ERROR;
  return matchRules(text, SYNC_RULES) ?? SYNC_GENERIC_ERROR;
}

/**
 * Specifiek voor de auth-laag: kent de fouten van Supabase Auth, waaronder
 * "email not confirmed" bij een account dat nog niet bevestigd is.
 */
export function toAuthErrorMessage(error: unknown): string {
  const text = extractMessage(error).toLowerCase();
  // Netwerkfouten herkennen we ook in de auth-laag (bv. bij signUp/signIn).
  return (
    matchRules(text, AUTH_RULES) ??
    matchRules(text, NETWORK_RULES) ??
    AUTH_GENERIC_ERROR
  );
}

/** Eerste regel waarvan een vangwoord in `text` (lowercase) voorkomt. */
function matchRules(text: string, rules: readonly Rule[]): string | null {
  const rule = rules.find((r) =>
    r.test.some((needle) =>
      typeof needle === "string" ? text.includes(needle) : needle.test(text),
    ),
  );
  return rule?.message ?? null;
}

/** Is dit de Supabase-fout dat het e-mailadres nog niet bevestigd is? */
export function isEmailNotConfirmed(error: unknown): boolean {
  const text = extractMessage(error).toLowerCase();
  return (
    text.includes("email not confirmed") || text.includes("email_not_confirmed")
  );
}

/**
 * Haal een bruikbare tekst uit een onbekende fout. Supabase geeft een `message`,
 * maar een `TypeError` of een netwerkfout heeft er soms geen of een
 * technische.
 *
 * Let op: sommige Supabase-fouten zetten de eigenlijke reden in `code` terwijl de
 * `message` generiek is. Daarom lezen we beide velden.
 */
function extractMessage(error: unknown): string {
  if (error === null || error === undefined) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;

  if (typeof error === "object") {
    const record = error as {
      message?: unknown;
      code?: unknown;
      error_description?: unknown;
    };

    const parts: string[] = [];
    for (const field of [
      record.code,
      record.message,
      record.error_description,
    ]) {
      if (typeof field === "string" && field) parts.push(field);
    }
    return parts.join(" ");
  }
  return "";
}
