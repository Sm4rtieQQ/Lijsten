import { beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { AuthRetryableFetchError } from "@supabase/supabase-js";

const { mockSetSession } = vi.hoisted(() => ({ mockSetSession: vi.fn() }));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { setSession: mockSetSession } },
  isSupabaseConfigured: true,
}));

import {
  __resetDeepLinkState,
  handleIncomingUrl,
  useDeepLink,
} from "./useDeepLink";
import { useAuth } from "./useAuth";
import {
  authLinkKind,
  isRecoveryUrl,
  isSignupConfirmationUrl,
  readParams,
  stripUrlHash,
} from "../lib/urlParams";

const AUTH = useAuth();

const SIGNUP_URL =
  "com.lijstjes.app://#access_token=abc&refresh_token=def&type=signup";
const RECOVERY_URL =
  "com.lijstjes.app://#access_token=abc&refresh_token=def&type=recovery";

describe("urlParams — pure URL-parser (AGENTS.md §8.11)", () => {
  it("leest query- én hash-parameters, ook bij een custom scheme", () => {
    const params = readParams(SIGNUP_URL);
    expect(params.get("access_token")).toBe("abc");
    expect(params.get("refresh_token")).toBe("def");
    expect(params.get("type")).toBe("signup");
  });

  it("herkent de herstel-link aan type=recovery", () => {
    expect(isRecoveryUrl(RECOVERY_URL)).toBe(true);
    expect(isRecoveryUrl(SIGNUP_URL)).toBe(false);
  });

  it("herkent de bevestigingslink alleen met type=signup én tokenpaar", () => {
    expect(isSignupConfirmationUrl(SIGNUP_URL)).toBe(true);
    // Zonder tokenpaar is het geen bruikbare bevestigingslink.
    expect(isSignupConfirmationUrl("http://localhost:5173/#type=signup")).toBe(
      false,
    );
    // Een herstel-link mag nooit als bevestiging doorgaan.
    expect(isSignupConfirmationUrl(RECOVERY_URL)).toBe(false);
  });

  it("benoemt het soort auth-link, ook zonder tokenpaar en bij een foutlink", () => {
    expect(authLinkKind(RECOVERY_URL)).toBe("recovery");
    expect(authLinkKind(SIGNUP_URL)).toBe("signup");
    // Een link zonder tokens is nog steeds een link van dat soort.
    expect(authLinkKind("com.lijstjes.app://#type=signup")).toBe("signup");
    expect(authLinkKind("com.lijstjes.app://#type=recovery")).toBe("recovery");
    // Supabase stuurt bij een verlopen link een fout in de hash, zonder type.
    expect(
      authLinkKind(
        "com.lijstjes.app://#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
      ),
    ).toBe("unknown");
    expect(authLinkKind("http://localhost:5173/")).toBeNull();
  });

  it("haalt de hash (met tokens) uit de URL", () => {
    expect(stripUrlHash("http://localhost:5173/#access_token=abc")).toBe(
      "http://localhost:5173/",
    );
    expect(stripUrlHash("http://localhost:5173/?a=1#access_token=abc")).toBe(
      "http://localhost:5173/?a=1",
    );
    expect(stripUrlHash("http://localhost:5173/")).toBe(
      "http://localhost:5173/",
    );
  });
});

describe("useDeepLink.handleIncomingUrl (AGENTS.md §8.11)", () => {
  beforeEach(() => {
    mockSetSession.mockReset();
    __resetDeepLinkState();
  });

  it("zet een sessie en markeert recovery bij een herstel-link", async () => {
    mockSetSession.mockResolvedValue({ error: null });

    await handleIncomingUrl(RECOVERY_URL);

    expect(mockSetSession).toHaveBeenCalledWith({
      access_token: "abc",
      refresh_token: "def",
    });
    expect(AUTH.recovery.value).toBe(true);
    expect(AUTH.justVerified.value).toBe(false);
  });

  it("zet een sessie en markeert de bevestiging bij een signup-link", async () => {
    mockSetSession.mockResolvedValue({ error: null });

    await handleIncomingUrl(SIGNUP_URL);

    expect(AUTH.justVerified.value).toBe(true);
    // Een bevestigingslink mag NIET naar de herstelweergave leiden.
    expect(AUTH.recovery.value).toBe(false);
  });

  it("doet niets bij een gewone URL", async () => {
    await handleIncomingUrl("http://localhost:5173/");

    expect(mockSetSession).not.toHaveBeenCalled();
    expect(AUTH.recovery.value).toBe(false);
    expect(AUTH.justVerified.value).toBe(false);
  });

  it("meldt een link zonder tokenpaar als ongeldig, zonder sessie", async () => {
    await handleIncomingUrl("com.lijstjes.app://#type=signup");
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(AUTH.justVerified.value).toBe(false);
    expect(AUTH.deepLinkProblem.value).toBe("signup");

    await handleIncomingUrl("com.lijstjes.app://#type=recovery");
    expect(mockSetSession).not.toHaveBeenCalled();
    expect(AUTH.recovery.value).toBe(false);
    expect(AUTH.deepLinkProblem.value).toBe("recovery");
  });

  it("meldt de foutlink van Supabase (verlopen) als ongeldig", async () => {
    await handleIncomingUrl(
      "com.lijstjes.app://#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired",
    );

    expect(mockSetSession).not.toHaveBeenCalled();
    expect(AUTH.deepLinkProblem.value).toBe("unknown");
  });

  it.each([
    ["recovery", RECOVERY_URL],
    ["signup", SIGNUP_URL],
  ])(
    "meldt een %s-link die setSession weigert, zonder vlag of crash",
    async (kind, url) => {
      mockSetSession.mockResolvedValue({ error: { message: "invalid" } });

      await handleIncomingUrl(url);

      expect(AUTH.justVerified.value).toBe(false);
      expect(AUTH.recovery.value).toBe(false);
      expect(AUTH.deepLinkProblem.value).toBe(kind);
    },
  );

  it("meldt een verbindingsfout als netwerkprobleem, niet als verlopen", async () => {
    mockSetSession.mockResolvedValue({
      error: new AuthRetryableFetchError("Failed to fetch", 0),
    });

    await handleIncomingUrl(RECOVERY_URL);

    expect(AUTH.deepLinkProblem.value).toBe("network");
    expect(AUTH.recovery.value).toBe(false);
  });

  it("meldt een link waarbij setSession een uitzondering gooit als netwerkprobleem", async () => {
    mockSetSession.mockRejectedValue(new Error("boom"));

    await handleIncomingUrl(RECOVERY_URL);

    expect(AUTH.deepLinkProblem.value).toBe("network");
  });

  it("sluit de verificatiepagina zodat het inlogscherm de melding toont", async () => {
    AUTH.setVerificationEmail("jij@voorbeeld.nl");

    await handleIncomingUrl("com.lijstjes.app://#type=signup");

    expect(AUTH.verificationEmail.value).toBeNull();
    expect(AUTH.deepLinkProblem.value).toBe("signup");
  });

  it("meldt niets terwijl een gebruiker is ingelogd (geen oude melding bij uitloggen)", async () => {
    AUTH.user.value = { id: "u1" } as never;
    try {
      await handleIncomingUrl("com.lijstjes.app://#type=recovery");
      expect(AUTH.deepLinkProblem.value).toBeNull();
    } finally {
      AUTH.user.value = null;
    }
  });

  it("wist de melding zodra een volgende link wel lukt", async () => {
    mockSetSession.mockResolvedValueOnce({ error: { message: "invalid" } });
    await handleIncomingUrl(RECOVERY_URL);
    expect(AUTH.deepLinkProblem.value).toBe("recovery");

    mockSetSession.mockResolvedValueOnce({ error: null });
    await handleIncomingUrl(RECOVERY_URL);
    expect(AUTH.deepLinkProblem.value).toBeNull();
  });

  it("laat een gewone URL de melding met rust", async () => {
    mockSetSession.mockResolvedValue({ error: { message: "invalid" } });
    await handleIncomingUrl(RECOVERY_URL);

    await handleIncomingUrl("http://localhost:5173/");

    expect(AUTH.deepLinkProblem.value).toBe("recovery");
  });

  it("kan in een component worden gebruikt en ruimt bij unmount op", () => {
    const wrapper = mount({
      setup() {
        return { dl: useDeepLink() };
      },
      template: "<div />",
    });
    const exposed = wrapper.vm as unknown as {
      dl: { handleIncomingUrl: (url: string) => Promise<void> };
    };
    expect(typeof exposed.dl.handleIncomingUrl).toBe("function");
    expect(() => wrapper.unmount()).not.toThrow();
  });
});
