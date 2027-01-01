<script setup lang="ts">
import { nextTick, onMounted, reactive, ref } from "vue";

import AuthCard from "./AuthCard.vue";
import UiButton from "./ui/UiButton.vue";
import UiField from "./ui/UiField.vue";
import UiFormMessage from "./ui/UiFormMessage.vue";
import PasswordInput from "./PasswordInput.vue";
import { useAuth } from "../composables/useAuth";
import { validateNewPassword } from "../lib/validation";

const emit = defineEmits<{ cancel: [] }>();

const { error, updatePassword } = useAuth();

const form = reactive({
  password: "",
  repeat: "",
  message: "",
});

const firstInput = ref<InstanceType<typeof PasswordInput> | null>(null);
const busy = ref(false);

async function onSubmit() {
  if (busy.value) return;

  const invalid = validateNewPassword(form.password, form.repeat);
  if (invalid) {
    form.message = invalid;
    return;
  }

  busy.value = true;
  form.message = "Wachtwoord wordt opgeslagen…";

  const ok = await updatePassword(form.password);
  busy.value = false;

  if (ok) {
    // De recovery-sessie is nu een gewone login; `App.vue` schakelt vanzelf
    // naar het overzicht omdat er een `user` is.
    form.message = "";
    return;
  }
  form.message = error.value ?? "Het wachtwoord kon niet worden opgeslagen.";
}

onMounted(async () => {
  await nextTick();
  firstInput.value?.focus();
});
</script>

<template>
  <AuthCard eyebrow="Nieuw wachtwoord">
    <form class="grid gap-4" novalidate @submit.prevent="onSubmit">
      <UiField label="Nieuw wachtwoord">
        <PasswordInput
          ref="firstInput"
          v-model="form.password"
          toggle-name="wachtwoord"
          autocomplete="new-password"
          hint
          aria-label="Nieuw wachtwoord"
          aria-describedby="reset-message"
        />
      </UiField>
      <UiField label="Wachtwoord herhalen">
        <PasswordInput
          v-model="form.repeat"
          toggle-name="wachtwoord herhalen"
          autocomplete="new-password"
          aria-label="Wachtwoord herhalen"
        />
      </UiField>
      <UiFormMessage id="reset-message">{{ form.message }}</UiFormMessage>
      <UiButton type="submit" block :disabled="busy">
        Wachtwoord opslaan
      </UiButton>
    </form>

    <UiButton
      variant="text"
      size="sm"
      class="mt-3 justify-self-start"
      @click="emit('cancel')"
    >
      Terug naar inloggen
    </UiButton>
  </AuthCard>
</template>
