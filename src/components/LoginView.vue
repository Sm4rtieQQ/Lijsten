<script setup lang="ts">
import { reactive } from "vue";

import AuthCard from "./AuthCard.vue";
import UiButton from "./ui/UiButton.vue";
import UiField from "./ui/UiField.vue";
import UiInput from "./ui/UiInput.vue";
import PasswordInput from "./PasswordInput.vue";
import { useAuth } from "../composables/useAuth";
import { LINK_EXPIRED, NETWORK_ERROR } from "../lib/errorMessages";

const emit = defineEmits<{ register: [] }>();

const {
  error,
  configured,
  deepLinkProblem,
  setDeepLinkProblem,
  signIn,
  resetPassword,
} = useAuth();

const form = reactive({
  email: "",
  password: "",
  message: "",
});

async function onLogin() {
  setDeepLinkProblem(null);
  form.message = "Bezig met inloggen…";
  const ok = await signIn(form.email.trim(), form.password);
  form.message = ok ? "" : (error.value ?? "Inloggen mislukt.");
}

async function onForgot() {
  setDeepLinkProblem(null);
  if (!form.email.trim()) {
    form.message = "Vul eerst je e-mailadres in.";
    return;
  }
  await resetPassword(form.email.trim());
  // De tekst over de beperkte aflevering staat in `useAuth.resetPassword`, zodat
  // er één bron van waarheid is.
  form.message = error.value ?? "";
}
</script>

<template>
  <AuthCard eyebrow="WELKOM BIJ">
    <p v-if="!configured" class="mt-[19px] text-xs leading-[1.5] text-muted">
      Supabase is niet geconfigureerd. Vul <code>.env</code> in (<code
        >VITE_SUPABASE_URL</code
      >
      en <code>VITE_SUPABASE_ANON_KEY</code>).
    </p>

    <!-- Een e-maillink die niet werkte (§8.11): één vaste NL-tekst, nooit de
         ruwe fout. Bij een herstellink een tik naar een nieuwe aanvraag. -->
    <div v-if="deepLinkProblem" class="mt-[19px] mb-[15px] grid gap-1">
      <p
        data-testid="auth-link-message"
        :data-state="
          deepLinkProblem === 'network' ? 'link-network' : 'link-expired'
        "
        :data-link="deepLinkProblem"
        role="alert"
        class="text-sm text-accent"
      >
        {{ deepLinkProblem === "network" ? NETWORK_ERROR : LINK_EXPIRED }}
      </p>
      <UiButton
        v-if="deepLinkProblem === 'recovery'"
        variant="text"
        size="sm"
        class="justify-self-start"
        data-testid="auth-link-retry"
        @click="onForgot"
      >
        Nieuwe herstellink aanvragen
      </UiButton>
    </div>

    <form class="grid gap-[15px]" novalidate @submit.prevent="onLogin">
      <UiField label="E-mailadres">
        <UiInput
          v-model.trim="form.email"
          type="email"
          autocomplete="email"
          placeholder="jij@voorbeeld.nl"
        />
      </UiField>
      <UiField label="Wachtwoord">
        <PasswordInput
          v-model="form.password"
          toggle-name="wachtwoord"
          autocomplete="current-password"
          placeholder="Minimaal 6 tekens"
          aria-label="Wachtwoord"
        />
      </UiField>
      <p
        data-testid="auth-message"
        role="status"
        aria-live="polite"
        class="min-h-[18px] text-sm text-accent"
      >
        {{ form.message }}
      </p>
      <UiButton type="submit" block class="mt-[25px]">
        Inloggen
        <template #trailing>&#8594;</template>
      </UiButton>
    </form>

    <UiButton
      variant="text"
      size="sm"
      class="-mt-1 justify-self-start"
      @click="onForgot"
    >
      Wachtwoord vergeten?
    </UiButton>

    <UiButton variant="secondary" block class="mt-3" @click="emit('register')">
      Registreren
    </UiButton>
  </AuthCard>
</template>
