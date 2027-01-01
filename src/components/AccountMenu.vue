<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { useAuth } from "../composables/useAuth";
import { flushBeforeSignOut } from "../composables/useSync";
import { useTheme } from "../composables/useTheme";
import { useWhatsNew } from "../composables/useWhatsNew";
import type { ThemePreference } from "../lib/theme";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiSegmented from "./ui/UiSegmented.vue";

/**
 * Accountmenu (§8.8): de knop met het paneel ernaast. Weergave, Wat is er
 * nieuw, e-mail en Uitloggen. `open` is een `v-model`, zodat `HomeView` het menu kan sluiten
 * (terugknop, §8.13).
 */
const open = defineModel<boolean>("open", { required: true });

const { user, signOut } = useAuth();

/** Weergave (LST-0053): per toestel, het menu blijft open na een keuze. */
const { preference: themePreference, setThemePreference } = useTheme();
const themeChoice = computed<ThemePreference>({
  get: () => themePreference.value,
  set: setThemePreference,
});
const themeOptions = [
  { value: "light", label: "Licht" },
  { value: "dark", label: "Donker" },
  { value: "system", label: "Systeem" },
] as const;

const accountRef = ref<HTMLElement | null>(null);
const accountButtonRef = ref<InstanceType<typeof UiIconButton> | null>(null);

function onDocumentClick(event: MouseEvent): void {
  if (accountRef.value && !accountRef.value.contains(event.target as Node)) {
    open.value = false;
  }
}

function onDocumentKeydown(event: KeyboardEvent): void {
  // ESC sluit het menu en zet de focus terug op de accountknop (E4).
  if (event.key === "Escape" && open.value) {
    open.value = false;
    accountButtonRef.value?.focus();
  }
}

onMounted(() => {
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onDocumentKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onDocumentKeydown);
});

function toggleAccount(): void {
  open.value = !open.value;
}

/**
 * Wat is er nieuw (§8.21): eerst het menu dicht en de focus op de accountknop;
 * de dialoog geeft de focus bij het sluiten daaraan terug.
 */
const { release: whatsNewRelease, openWhatsNew } = useWhatsNew();
function onWhatsNew(): void {
  open.value = false;
  accountButtonRef.value?.focus();
  openWhatsNew();
}

// --- Uitloggen (§7.3): uitloggen wist de outbox, dus eerst alles versturen. ---
// Blijven er wijzigingen achter (offline of fout), dan wordt de knop gewapend
// met de twee-staps bevestiging van §8.6; pas de tweede klik logt uit.
const LOGOUT_KEY = "logout";
const loggingOut = ref(false);
const {
  arm: armLogout,
  disarm: disarmLogout,
  isArmed: isLogoutArmed,
  dispose: disposeLogoutConfirm,
} = useArmedConfirm(() => void doSignOut());
onBeforeUnmount(disposeLogoutConfirm);

// Menu dicht → bevestiging vervalt.
watch(open, (isOpen) => {
  if (!isOpen) disarmLogout();
});

async function doSignOut(): Promise<void> {
  open.value = false;
  await signOut();
}

async function onLogout(): Promise<void> {
  if (loggingOut.value) return;
  if (isLogoutArmed(LOGOUT_KEY)) {
    armLogout(LOGOUT_KEY); // tweede klik: toch uitloggen
    return;
  }
  loggingOut.value = true;
  const safe = await flushBeforeSignOut();
  loggingOut.value = false;
  if (safe) await doSignOut();
  else armLogout(LOGOUT_KEY);
}

/** Paneel en menu-items. Uitloggen gewapend volgt §8.6. */
const menu = {
  panel:
    "absolute top-12 right-0 z-5 grid w-[232px] gap-1 rounded-lg border border-line bg-surface p-3 shadow-md",
  /* 36px hoog; het onzichtbare vlak maakt het klikvlak 44px (§9, LST-0139). */
  action:
    "relative rounded-sm px-2 py-[10px] text-left after:absolute after:inset-x-0 after:top-1/2 after:h-touch after:-translate-y-1/2 after:content-[''] hover:bg-accent-soft hover:text-accent-dark",
  whatsNew: "mt-1.5 text-xs text-muted",
  /* Kopje van een blok; het tweede blok (Account) krijgt een dunne lijn erboven. */
  heading: "mx-2",
  divider: "mx-2 mt-[10px] border-t border-line pt-[10px]",
  email: "overflow-hidden px-2 pt-[2px] pb-1 text-xs text-ellipsis text-muted",
  note: "mx-2 mt-1 text-xs leading-[1.4] text-accent-dark",
  logout:
    "text-xs text-muted disabled:cursor-default disabled:opacity-60 aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:text-on-accent aria-pressed:hover:bg-accent-dark aria-pressed:hover:text-on-accent",
} as const;
</script>

<template>
  <div ref="accountRef" class="relative flex items-center gap-[14px]">
    <UiIconButton
      ref="accountButtonRef"
      label="Account en acties"
      :aria-expanded="open"
      aria-controls="account-panel"
      @click="toggleAccount"
    >
      <svg class="stroke-[1.7]" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 7h16M4 12h16M4 17h16" />
      </svg>
    </UiIconButton>
    <div id="account-panel" :class="menu.panel" :hidden="!open">
      <div :class="menu.heading">
        <UiEyebrow>Weergave</UiEyebrow>
      </div>
      <UiSegmented
        v-model="themeChoice"
        label="Weergave"
        :options="themeOptions"
        class="mx-2 mt-[6px] mb-1"
        data-testid="theme-setting"
      />
      <button
        v-if="whatsNewRelease"
        :class="[menu.action, menu.whatsNew]"
        type="button"
        data-testid="whats-new-open"
        @click="onWhatsNew"
      >
        Wat is er nieuw
      </button>
      <div :class="menu.divider">
        <UiEyebrow>Account</UiEyebrow>
      </div>
      <span :class="menu.email">{{ user?.email }}</span>
      <p v-if="isLogoutArmed(LOGOUT_KEY)" :class="menu.note" role="status">
        Niet alle wijzigingen zijn verstuurd. Ze gaan verloren als je nu
        uitlogt.
      </p>
      <button
        :class="[menu.action, menu.logout]"
        type="button"
        data-testid="logout"
        :disabled="loggingOut"
        :aria-pressed="isLogoutArmed(LOGOUT_KEY) ? 'true' : 'false'"
        :aria-label="
          isLogoutArmed(LOGOUT_KEY)
            ? 'Bevestigen: toch uitloggen, niet-verstuurde wijzigingen gaan verloren'
            : undefined
        "
        @click="onLogout"
      >
        {{
          loggingOut
            ? "Versturen…"
            : isLogoutArmed(LOGOUT_KEY)
              ? "Toch uitloggen"
              : "Uitloggen"
        }}
      </button>
    </div>
  </div>
</template>
