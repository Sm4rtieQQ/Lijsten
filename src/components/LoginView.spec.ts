import { beforeEach, describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import LoginView from "./LoginView.vue";
import { useAuth } from "../composables/useAuth";
import { LINK_EXPIRED, NETWORK_ERROR } from "../lib/errorMessages";

describe("LoginView (AGENTS.md §8.9)", () => {
  it("toont het inlogformulier met Inloggen en Wachtwoord vergeten?", () => {
    const wrapper = mount(LoginView);
    const text = wrapper.text();

    expect(text).toContain("Inloggen");
    expect(text).toContain("Wachtwoord vergeten?");
  });

  it("toont een Registreren-knop die 'register' emit", async () => {
    const wrapper = mount(LoginView);
    const register = wrapper
      .findAll("button")
      .find((button) => button.text().includes("Registreren"));

    expect(register).toBeDefined();
    await register?.trigger("click");
    expect(wrapper.emitted("register")).toBeTruthy();
  });

  it("bevat geen uitnodigingshint meer", () => {
    const wrapper = mount(LoginView);
    expect(wrapper.text().toLowerCase()).not.toContain("uitnodiging");
  });

  describe("e-maillink die niet werkte (§8.11)", () => {
    const AUTH = useAuth();

    beforeEach(() => AUTH.setDeepLinkProblem(null));

    it("toont geen melding zonder probleem", () => {
      const wrapper = mount(LoginView);
      expect(wrapper.find('[data-testid="auth-link-message"]').exists()).toBe(
        false,
      );
    });

    it("meldt een verlopen link als alert, met vaste tekst", async () => {
      AUTH.setDeepLinkProblem("signup");
      const wrapper = mount(LoginView);

      const alert = wrapper.get('[data-testid="auth-link-message"]');
      expect(alert.attributes("role")).toBe("alert");
      expect(alert.attributes("data-state")).toBe("link-expired");
      expect(alert.attributes("data-link")).toBe("signup");
      expect(alert.text()).toBe(LINK_EXPIRED);
      expect(alert.text()).toBe(
        "Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.",
      );
      // Een bevestigingslink: geen extra route, de gebruiker kan gewoon inloggen.
      expect(wrapper.find('[data-testid="auth-link-retry"]').exists()).toBe(
        false,
      );
    });

    it("meldt een verbindingsfout met een eigen tekst, zonder herstelknop", () => {
      AUTH.setDeepLinkProblem("network");
      const wrapper = mount(LoginView);

      const alert = wrapper.get('[data-testid="auth-link-message"]');
      expect(alert.attributes("role")).toBe("alert");
      expect(alert.attributes("data-state")).toBe("link-network");
      expect(alert.text()).toBe(NETWORK_ERROR);
      expect(wrapper.find('[data-testid="auth-link-retry"]').exists()).toBe(
        false,
      );
    });

    it("wist de melding zodra de gebruiker op Inloggen tikt", async () => {
      AUTH.setDeepLinkProblem("recovery");
      const wrapper = mount(LoginView);

      await wrapper.get("form").trigger("submit");

      expect(wrapper.find('[data-testid="auth-link-message"]').exists()).toBe(
        false,
      );
    });

    it("biedt bij een herstellink een tik naar Wachtwoord vergeten", async () => {
      AUTH.setDeepLinkProblem("recovery");
      const wrapper = mount(LoginView);

      await wrapper.get('[data-testid="auth-link-retry"]').trigger("click");
      // Zonder e-mailadres vraagt het scherm er eerst om; de melding is weg.
      expect(wrapper.get('[data-testid="auth-message"]').text()).toBe(
        "Vul eerst je e-mailadres in.",
      );
      expect(wrapper.find('[data-testid="auth-link-message"]').exists()).toBe(
        false,
      );
    });
  });
});
