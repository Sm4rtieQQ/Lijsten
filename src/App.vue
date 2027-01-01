<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onErrorCaptured,
  onMounted,
  onUnmounted,
  ref,
  watch,
} from "vue";

import HomeView from "./components/HomeView.vue";
import ListDetailView from "./components/ListDetailView.vue";
import LoginView from "./components/LoginView.vue";
import ParkedChangesDialog from "./components/ParkedChangesDialog.vue";
import PullToRefresh from "./components/PullToRefresh.vue";
import RegisterView from "./components/RegisterView.vue";
import ResetPasswordView from "./components/ResetPasswordView.vue";
import SplashView from "./components/SplashView.vue";
import TodoListDetailView from "./components/TodoListDetailView.vue";
import UiBanner from "./components/ui/UiBanner.vue";
import VerifyEmailView from "./components/VerifyEmailView.vue";
import WhatsNewDialog from "./components/WhatsNewDialog.vue";
import { useAuth, wasLastSignOutUserInitiated } from "./composables/useAuth";
import {
  disposeBackButton,
  initBackButton,
} from "./composables/useBackNavigation";
import { initDeepLink, useDeepLink } from "./composables/useDeepLink";
import { useLists } from "./composables/useLists";
import { useParkedDialog } from "./composables/useParkedDialog";
import { useSplash } from "./composables/useSplash";
import {
  hideStorageFull,
  showStorageFull,
  storageFullVisible,
} from "./composables/useStorageNotice";
import { startTheme } from "./composables/useTheme";
import {
  bindSyncUser,
  flushNow,
  resumeSync,
  syncWithServerIfStale,
} from "./composables/useSync";
import { STORAGE_FULL } from "./lib/errorMessages";
import { StorageFullError } from "./lib/storage";
import { prepareWhatsNew } from "./composables/useWhatsNew";

const {
  user,
  initialized,
  recovery,
  verificationEmail,
  justVerified,
  init,
  setJustVerified,
} = useAuth();
const {
  activeListId,
  activeSection,
  activeTodoListId,
  activeTodoTab,
  hydrate,
  reset,
} = useLists();

const { showParked } = useParkedDialog();

// Registratie is een eigen scherm naast het inlogscherm (AGENTS.md §8.9).
const registerOpen = ref(false);

const sessionKey = ref(0);

// Laadscherm (§8.7): tonen zolang auth niet geïnitialiseerd is én tijdens de
// eerste hydrate van een ingelogde gebruiker — met 3 s als vangnet, zodat het
// overzicht nooit lang leeg flitst en een trage server de app niet blokkeert.
const {
  hydrating,
  minSplashDone,
  startMinSplash,
  beginHydrate,
  stopHydrating,
  dispose,
} = useSplash();

const showSplash = computed(
  () => !initialized.value || hydrating.value || !minSplashDone.value,
);

// Zodra er een verificatiemail is verstuurd, is het registratiescherm niet meer
// nodig: App.vue toont dan de verificatiepagina. Zo komt de gebruiker na
// "Terug naar inloggen" weer op het inlogscherm uit (i.p.v. het registratiescherm).
watch(verificationEmail, (value) => {
  if (value) registerOpen.value = false;
});

// Groene bevestiging na het klikken op de verificatielink (§7.6/§8.11). Pas
// starten als het laadscherm weg is, anders gaat de zichtbare tijd verloren.
const VERIFIED_BANNER_MS = 5000;
let verifiedTimer: ReturnType<typeof setTimeout> | null = null;

watch(
  [justVerified, showSplash],
  ([verified, splash]) => {
    if (!verified) {
      if (verifiedTimer) {
        clearTimeout(verifiedTimer);
        verifiedTimer = null;
      }
      return;
    }
    if (splash || verifiedTimer) return;
    verifiedTimer = setTimeout(() => {
      verifiedTimer = null;
      setJustVerified(false);
    }, VERIFIED_BANNER_MS);
  },
  { immediate: true },
);

// Volle opslag (§7.5): een wijziging zonder eigen veld (afvinken, verwijderen)
// gooit uit een klik-handler ergens onder deze component. Alleen die fout wordt
// hier een melding; elke andere gaat door naar Vue.
onErrorCaptured((error) => {
  if (!(error instanceof StorageFullError)) return;
  showStorageFull();
  return false;
});

// Zolang het laadscherm dekt, het body-scrollen uitschakelen (C2): de vaste,
// `overflow: hidden`-splash dekt weliswaar het scherm, maar scroll-input zou
// anders nog bij de onderliggende pagina terechtkomen.
watch(
  showSplash,
  (show) => {
    document.body.classList.toggle("overflow-hidden", show);
  },
  { immediate: true },
);

// Een andere pagina of sectie begint bovenaan (LST-0073). De pagina's staan met
// `v-show` in hetzelfde document, dus de scrollstand van de vorige pagina bleef
// staan: in liggend stond het overzicht dan voorbij zijn kop en deed de swipe
// omlaag (§8.14, alleen bij `scrollY === 0`) niets. Dat geldt ook voor de twee
// weergaven van een takenlijst (LST-0088). Alleen deze vier keuzes tellen, een
// update binnen de pagina (sync, item toevoegen) scrolt niet.
watch(
  [activeListId, activeTodoListId, activeSection, activeTodoTab],
  () => {
    window.scrollTo(0, 0);
  },
  { flush: "post" },
);

// Bij wisselen van gebruiker: volledig opnieuw hydrateren (of legen).
// Ook bij een directe wissel A → B (zonder logout-event) wordt de vorige
// sessie eerst volledig gewist (per-user keys + in-memory state).
//
// Bewust op het **id** en niet op het `user`-object (§8.13): supabase-js vuurt
// bij elke terugkeer naar de app `SIGNED_IN`/`TOKEN_REFRESHED` met een nieuw
// object voor dezelfde gebruiker. Daarop opnieuw hydrateren toonde het
// laadscherm en zette de app terug op het overzicht.
watch(
  () => user.value?.id ?? null,
  (nextId, prevId) => {
    if (!nextId) {
      stopHydrating();
      // Alleen een uitlog-actie van de gebruiker wist de gegevens. Eindigt de
      // sessie buiten hem om, dan blijven cache en outbox staan zodat niets van
      // de nog niet verstuurde wijzigingen verloren gaat (§7.3).
      reset({ keepStoredData: !wasLastSignOutUserInitiated() });
      bindSyncUser(null);
      sessionKey.value += 1;
      return;
    }
    if (prevId) {
      reset();
      bindSyncUser(null);
    }
    // Vóór de pull van hydrate: die vult de cache waar dit naar kijkt (§8.21).
    prepareWhatsNew(nextId);
    // Eerst de sync binden: hydrate synchroniseert via useSync (§7.4).
    bindSyncUser(nextId);
    beginHydrate(hydrate(nextId));
    sessionKey.value += 1;
  },
  { immediate: true },
);

// Wisselen van app/tabblad (§7.3/§7.4):
// - naar de achtergrond: wachtende wijzigingen meteen versturen (best effort;
//   de outbox staat lokaal en gaat anders bij de volgende start mee);
// - terug: de cloud inhalen (debounced), hooguit één keer per 30 s.
let pullTimer: ReturnType<typeof setTimeout> | null = null;

function onVisibilityChange(): void {
  if (!user.value) return;
  if (document.visibilityState === "hidden") {
    void flushNow();
    return;
  }
  if (pullTimer) clearTimeout(pullTimer);
  pullTimer = setTimeout(() => {
    pullTimer = null;
    void syncWithServerIfStale();
  }, 800);
}

/**
 * Terugknop die geen scherm of dialoog afhandelde (§8.13): de auth-schermen
 * gaan terug naar inloggen, in dezelfde volgorde als de view-keuze hieronder.
 * `false` = niets te doen; dan gaat de app naar het Android-startscherm.
 */
function onUnhandledBack(): boolean {
  if (showSplash.value) return false;
  if (recovery.value) {
    recovery.value = false;
    return true;
  }
  if (user.value) return false;
  if (verificationEmail.value) {
    verificationEmail.value = null;
    return true;
  }
  if (registerOpen.value) {
    registerOpen.value = false;
    return true;
  }
  return false;
}

// Weergave (LST-0053): index.html zette het thema al; dit volgt het toestel
// live en zet de Android-systeembalken.
let stopTheme: (() => void) | null = null;

onMounted(() => {
  stopTheme = startTheme();
  // Eén plek die de auth initialiseert (A2.2): de composable blijft testbaar.
  void init(() => void resumeSync());
  void initBackButton(onUnhandledBack);
  // Deep link + webvariant van bevestiging en herstel (AGENTS.md §8.11).
  // `useDeepLink()` registreert de opruiming van de `appUrlOpen`-listener.
  useDeepLink();
  initDeepLink();
  document.addEventListener("visibilitychange", onVisibilityChange);
  startMinSplash();
});
onBeforeUnmount(() => {
  stopTheme?.();
  disposeBackButton();
  document.removeEventListener("visibilitychange", onVisibilityChange);
  if (pullTimer) clearTimeout(pullTimer);
  if (verifiedTimer) {
    clearTimeout(verifiedTimer);
    verifiedTimer = null;
  }
  dispose();
});
// Na de onderliggende pagina's: een naamveld kan bij het sluiten de balk nog
// aanzetten.
onUnmounted(hideStorageFull);
</script>

<template>
  <!-- App-shell: veilige zones (notch + home-indicator) via de
       safe-area-tokens, AGENTS.md §8.12. -->
  <div
    class="m-auto min-h-dvh w-[min(100%,760px)] pt-[calc(48px+--theme(--spacing-safe-top))] pr-[calc(28px+--theme(--spacing-safe-right))] pb-[calc(64px+--theme(--spacing-safe-bottom))] pl-[calc(28px+--theme(--spacing-safe-left))] max-sm:pt-[calc(32px+--theme(--spacing-safe-top))] max-sm:pr-[calc(18px+--theme(--spacing-safe-right))] max-sm:pb-[calc(48px+--theme(--spacing-safe-bottom))] max-sm:pl-[calc(18px+--theme(--spacing-safe-left))]"
  >
    <!-- Eén balk tegelijk: volle opslag (§7.5) gaat voor de groene
         bevestiging na e-mailverificatie (§7.6). -->
    <UiBanner
      v-if="storageFullVisible"
      tone="negative"
      data-testid="storage-banner"
    >
      {{ STORAGE_FULL }}
    </UiBanner>
    <UiBanner v-else-if="justVerified && !showSplash" tone="success">
      Je account is bevestigd.
    </UiBanner>

    <!-- View-keuze zonder router (A4.2): de volgorde is Splash → herstel →
         ingelogd → verificatie → registratie → inloggen. Herstel gaat vóór
         `user`, anders zou de recovery-sessie meteen het overzicht tonen en kon
         het nieuwe wachtwoord nooit gezet worden. Het laadscherm dekt zowel
         `!initialized` als de eerste hydrate (C3, max. 3 s), plus een
         minimumtoonduur van 400 ms op elke koude start. -->
    <SplashView v-if="showSplash" />
    <ResetPasswordView v-else-if="recovery" @cancel="recovery = false" />
    <template v-else-if="user">
      <!-- De views blijven gemonteerd; v-show bepaalt welke zichtbaar is
           (en start de fade-animatie opnieuw bij elke wissel). Een open
           takenlijst heeft een eigen pagina, zoals een lijst (LST-0051). -->
      <HomeView v-show="!activeListId && !activeTodoListId" />
      <ListDetailView v-show="!!activeListId" />
      <TodoListDetailView v-show="!!activeTodoListId" />
      <!-- Swipe omlaag synchroniseert, op elk scherm (§8.14). -->
      <PullToRefresh />
      <!-- Buiten de views: in een verborgen view toont een dialoog niets (§8.21). -->
      <WhatsNewDialog />
    </template>
    <VerifyEmailView
      v-else-if="verificationEmail"
      @back="verificationEmail = null"
    />
    <RegisterView v-else-if="registerOpen" @cancel="registerOpen = false" />
    <LoginView v-else :key="sessionKey" @register="registerOpen = true" />
    <!-- Niet verstuurde wijzigingen, achter elke sync-pill (§7.4). Uitloggen
         leegt ze, en dan sluit het venster zichzelf. -->
    <ParkedChangesDialog v-if="showParked" @close="showParked = false" />
  </div>
</template>
