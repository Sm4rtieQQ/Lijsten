import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const { mockUpdateUser } = vi.hoisted(() => ({ mockUpdateUser: vi.fn() }));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: { updateUser: mockUpdateUser } },
  isSupabaseConfigured: true,
}));

import ResetPasswordView from "./ResetPasswordView.vue";
import { setRecovery, useAuth } from "../composables/useAuth";
import { AUTH_GENERIC_ERROR, NETWORK_ERROR } from "../lib/errorMessages";
import {
  PASSWORD_REQUIRED,
  PASSWORD_TOO_SHORT,
  PASSWORDS_DIFFER,
} from "../lib/validation";

async function submit(password: string, repeat: string) {
  const wrapper = mount(ResetPasswordView);
  const [first, second] = wrapper.findAll("input");
  await first!.setValue(password);
  await second!.setValue(repeat);
  await wrapper.get("form").trigger("submit");
  await flushPromises();
  return wrapper;
}

describe("ResetPasswordView (nieuw wachtwoord na herstel-link)", () => {
  const AUTH = useAuth();

  beforeEach(() => {
    mockUpdateUser.mockReset();
    mockUpdateUser.mockResolvedValue({ error: null });
    AUTH.error.value = null;
    setRecovery(true);
  });

  it.each([
    ["leeg", "", "", PASSWORD_REQUIRED],
    ["te kort", "abc", "abc", PASSWORD_TOO_SHORT],
    ["verschillend", "geheim123", "geheim124", PASSWORDS_DIFFER],
  ])(
    "%s: toont de melding en roept de server niet aan",
    async (_n, a, b, msg) => {
      const wrapper = await submit(a, b);

      expect(wrapper.get('[data-testid="auth-message"]').text()).toBe(msg);
      expect(mockUpdateUser).not.toHaveBeenCalled();
      expect(AUTH.recovery.value).toBe(true);
    },
  );

  it("beide velden hebben een eigen oog-knop (LST-0101)", async () => {
    const wrapper = mount(ResetPasswordView);
    const types = () =>
      wrapper.findAll("input").map((input) => input.attributes("type"));

    expect(types()).toEqual(["password", "password"]);

    await wrapper
      .get('button[aria-label="Toon wachtwoord herhalen"]')
      .trigger("click");
    expect(types()).toEqual(["password", "text"]);

    await wrapper.get('button[aria-label="Toon wachtwoord"]').trigger("click");
    expect(types()).toEqual(["text", "text"]);
  });

  it("slaat het wachtwoord op en sluit de herstelmodus", async () => {
    const wrapper = await submit("geheim123", "geheim123");

    expect(mockUpdateUser).toHaveBeenCalledWith({ password: "geheim123" });
    expect(AUTH.recovery.value).toBe(false);
    expect(wrapper.get('[data-testid="auth-message"]').text()).toBe("");
  });

  it("toont een Nederlandse servertekst bij een weigering", async () => {
    mockUpdateUser.mockResolvedValue({
      error: { message: "Auth session missing!" },
    });

    const wrapper = await submit("geheim123", "geheim123");

    const text = wrapper.get('[data-testid="auth-message"]').text();
    expect(text).toBe(AUTH_GENERIC_ERROR);
    expect(AUTH.recovery.value).toBe(true);
  });

  it("toont de netwerktekst als de aanvraag zelf mislukt", async () => {
    mockUpdateUser.mockRejectedValue(new TypeError("Failed to fetch"));

    const wrapper = await submit("geheim123", "geheim123");

    expect(wrapper.get('[data-testid="auth-message"]').text()).toBe(
      NETWORK_ERROR,
    );
  });

  it("emit 'cancel' bij Terug naar inloggen", async () => {
    const wrapper = mount(ResetPasswordView);
    const back = wrapper
      .findAll("button")
      .find((b) => b.text().includes("Terug naar inloggen"));

    await back!.trigger("click");

    expect(wrapper.emitted("cancel")).toHaveLength(1);
  });
});
