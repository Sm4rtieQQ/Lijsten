# AGENTS.md — Lijstjes

> **Context:** Dit is een vibe-coded applicatie — onoverzichtelijk en met fouten. We gaan dit systematisch verbeteren. Werk altijd volgens deze richtlijnen.

## 1. Doel & werkwijze

- Lees eerst het Kendo-issue en, als die er is, `docs/plans/<KEY>/PLAN.md` (met `DECISIONS.md`) voordat je begint met implementeren. `docs/tasks*.md` zijn historie (fases 5 t/m 9); er staat geen open werk meer in.
- Werk **web-first**: bouw en test eerst in de browser (`npm run dev`). De Android-export gebeurt **alleen** nadat de gebruiker expliciet heeft aangegeven dat de webversie goed is.
- Houd veranderingen klein en testbaar. Eén taak per keer, en zet een taak pas op `[x]` nadat deze aantoonbaar is afgerond en getest.
- Nieuwe of gewijzigde **logica hoort getest te worden met vitest** (`npm run test`), naast handmatig testen in de browser.
- Dit project gebruikt **TypeScript** strict + **Vue 3 Composition API** met `<script setup>`.
- **Werk wordt bijgehouden in Kendo** (tenant `tinkerberg.kendo.dev`, project **Lijsten**, sleutel `LST`, bv. `LST-0026`). GitHub-issues tot en met #53 zijn historie (geïmporteerd als LST-0002 t/m LST-0025); nieuw werk komt **niet** meer in GitHub-issues maar in Kendo.
- **Branchflow:** `development` is de standaard- en integratiebranch; `main` krijgt alleen merges vanuit `development` (CI en deploy: §10.3 en §10.4). Werkbranches heten `<type>/lst-<nnnn>-<slug>` (bv. `feat/lst-0026-sorteren`, `fix/…`, `chore/…`) en worden afgesplitst van `development`. Een PR gaat naar `development`; de PR-titel eindigt op de sleutel (bv. `Sorteer lijstjes op naam (LST-0026)`). PRs naar `development` worden gemerged door de commander van Mission Control zodra CI (`checks`) groen is en er geen reviewdraad open staat; `development` → `main` (een release) wordt alleen door de eigenaar gemerged.

## 2. Techstack

| Onderdeel       | Technologie                                                                                                      |
| --------------- | ---------------------------------------------------------------------------------------------------------------- |
| Frontend        | Vue 3.5+, TypeScript (strict), Composition API (`<script setup lang="ts">`)                                      |
| Build tool      | [Vite](https://vitejs.dev/)                                                                                      |
| Backend/Auth/DB | [Supabase](https://supabase.com/) (Auth + Postgres + Row Level Security)                                         |
| Auth            | **Open registratie met e-mailverificatie** — bevestiging verplicht vóór toegang (§7.6)                           |
| Mobile          | [Capacitor](https://capacitorjs.com/) Android                                                                    |
| Stijl           | Tailwind CSS v4 (`@tailwindcss/vite`): tokens in `src/styles/tokens.css`, primitives in `src/components/ui` (§9) |
| Code kwaliteit  | [Prettier](https://prettier.io/) (moet altijd toegepast worden) + [ESLint](https://eslint.org/) (`npm run lint`) |
| Typechecking    | `vue-tsc -b` (strict, project references) — een typefout blokkeert de build                                      |
| Tests           | [Vitest](https://vitest.dev/) + `@vue/test-utils` + `jsdom` (`npm run test`)                                     |

## 3. Commando's

| Commando                | Doel                                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`           | Start Vite dev-server (localhost). Gebruik dit voor webontwikkeling.                                                                                            |
| `npm run build`         | Typecheck (`vue-tsc -b`) + build met Vite. Produceert `dist/`. **Mag niet slagen als er typefouten zijn.**                                                      |
| `npm run lint`          | ESLint (flat config in `eslint.config.js`: JS, typescript-eslint en eslint-plugin-vue; layoutregels staan uit via `eslint-config-prettier`). Moet exit 0 geven. |
| `npm run typecheck`     | Alleen de typecheck (`vue-tsc -b`), zonder Vite-build.                                                                                                          |
| `npm run test`          | Voert de vitest-tests één keer uit (niet-watch). **Verplicht** voordat een taak op `[x]` mag.                                                                   |
| `npm run test:watch`    | Vitest in watchmodus, voor tijdens het ontwikkelen.                                                                                                             |
| `npm run preview`       | Preview van de productie-build (`dist/`) lokaal.                                                                                                                |
| `npm run preview:host`  | Test de productie-build op je telefoon via het lokale netwerk (`vite preview --host`). PWA-installatie vereist HTTPS; LAN-http is alleen voor lay-out.          |
| `npm run verify:data`   | Bundelt en voert `scripts/verify-data-layer.ts` uit: geautomatiseerde checks van de data-laag (per-user isolatie, geen bulk-wipe, FIFO outbox, retry/backoff).  |
| `npm run android:sync`  | `npx cap sync android` — kopieert `dist/` naar Android (`webDir: dist`). Alleen gebruiken nadat er een succesvolle build is.                                    |
| `npm run android:build` | `npx cap build android --androidreleasetype APK` — bouwt een **release**-APK. **Pas uitvoeren na akkoord van de gebruiker.**                                    |
| `npm run format`        | Voert Prettier uit over de codebase (of alleen gewijzigde bestanden).                                                                                           |
| `npm run format:check`  | Controleert of alles al geformat is (zonder te schrijken).                                                                                                      |

> **Let op:** `npm run test` en `npm run test:watch` bestaan sinds fase G (vitest + `@vue/test-utils` + `jsdom`, zie `docs/task_02.md`). Spec-bestanden (`*.spec.ts`) staan naast de code en worden door `vue-tsc -b` strikt meegetypecheckt. Zie ook §5: `onMounted` hoort in de component, zodat composables testbaar blijven.

> **Let op bij Android-APK's:** er is geen `npm run android:debug`. Voor een **debug**-APK (snel testen/sideload, ondertekend met het systeem debug keystore) gebruik je `./gradlew assembleDebug` vanuit `android/`, of `npx cap run android` voor directe installatie op een device. `npm run android:build` bouwt een _release_-APK; die is ondertekend zolang `android/keystore.properties` bestaat (anders ongetekend en niet installeerbaar). Zie §10.2.

## 4. Projectstructuur

Gebruik deze mappenboom. Componenten raken **nooit** direct `localStorage` of Supabase aan — alleen via composables/stores.

```text
Lijsten/
├── .env.example            # Template voor env-variabelen (committen)
├── .env                    # Lokale secrets (NIET committen)
├── .gitignore
├── .prettierrc.json
├── AGENTS.md               # Deze file
├── docs/
│   ├── tasks.md            # Historie: voortgang per fase
│   ├── task_02.md          # Afgerond plan: fase 5 (uitnodiging, dubbele bevestiging, laadscherm, UI-fixes)
│   ├── tasks_03.md         # Plan fase 6: open registratie + e-mailverificatie
│   ├── tasks_04.md         # Refactor (gedrag ongewijzigd)
│   ├── tasks_05.md         # Plan fase 8: navigatie, synchroniseren en slepen (N6 wacht op akkoord)
│   ├── tasks_06.md         # Afgerond plan: minder verkeer tussen app en server
│   ├── plans/<KEY>/        # PLAN.md + DECISIONS.md per Kendo-issue (nieuw werk)
│   ├── bugs/<slug>/        # BUG.md per bugfix
│   ├── research/           # Onderzoeksnotities (Navigator), o.a. de repo-review
│   └── device-tests.md     # Handmatige apparaattests (Android)
├── .maestro/               # Maestro-flows + common/ en run.sh (Android-UI-tests)
├── CHANGELOG.md            # Wijzigingen per versie; `### In het kort` komt in de app (§8.21)
├── README.md               # Korte introductie en commando's
├── .gitattributes          # eol=lf, zodat Prettier ook op Windows schoon is
├── index.html              # Vite entry (PWA-/iOS-meta)
├── package.json
├── capacitor.config.json   # webDir: dist
├── vite.config.ts          # Vite + vitest config
├── tsconfig.json           # Project references (app + node)
├── tsconfig.app.json
├── tsconfig.node.json
├── supabase/               # SQL voor de SQL Editor van Supabase, in deze volgorde uitvoeren:
│   ├── schema.sql          # 1. Schema + RLS voor lists/list_items (idempotent)
│   ├── verification.sql    # 2. E-mailverificatie: RLS-grendel + checklist instellingen
│   ├── reorder.sql         # 3. Functies reorder_items/reorder_lists: volgorde in één request (§7.3)
│   └── tasks.sql           # 4. Tabellen todo_lists + tasks, RLS, functies reorder_todo_lists/reorder_tasks (Taken; los van lists/list_items)
├── public/                 # PWA-assets: manifest.webmanifest, sw.js, icons/, favicon.svg
├── .github/                # CI-workflows (workflows/, zie §10.4) en dependabot.yml
├── scripts/
│   └── verify-data-layer.ts  # Geautomatiseerde fase 2 checks (npm run verify:data)
├── src/
│   ├── App.vue             # View-switching: splash / login / registratie / verificatie / overzicht / detail
│   ├── main.ts
│   ├── styles/main.css     # Enige CSS-ingang (main.ts): laagvolgorde, Tailwind, base-laag
│   ├── styles/tokens.css   # Designtokens (@theme): kleuren, radii, lettergroottes, schaduwen, animaties, safe-area; plus de donkere waarden (§8.20)
│   ├── styles/fonts.css    # @font-face van de zelf gehoste fonts (src/assets/fonts/)
│   ├── env.d.ts            # TypeScript env types
│   ├── types/
│   │   ├── app.ts          # Domeintypes: Lijst, Item, Taak, Takenlijst
│   │   └── sync.ts         # Outbox-operaties en OutboxEntry
│   ├── components/
│   │   ├── AuthCard.vue          # Gedeelde kaart van de auth-schermen
│   │   ├── PasswordInput.vue     # Wachtwoordveld met oog-toggle, met een korte hint bij een grote letter (§9)
│   │   ├── AddInput.vue          # Veld voor een nieuw item of een nieuwe taak, met een korte hint bij een grote letter (§9)
│   │   ├── NameInput.vue         # Naamveld voor een nieuw lijstje of een nieuwe takenlijst, met een kort voorbeeld bij een grote letter (§9)
│   │   ├── icons/                # Gedeelde SVG-iconen (sleephandvat, potlood, prullenbak, vinkje)
│   │   ├── ui/                   # Tailwind-primitives: UiButton, UiCheck, UiIconButton, UiSpinner, UiField, UiInput, UiTextarea, UiSelect, UiDateField, UiDialog, UiEyebrow, UiAccentLine, UiSegmented, UiDayCell, UiWeekGrid, UiBanner, UiFieldError
│   │   ├── SplashView.vue        # Laadscherm (staat bij het opstarten)
│   │   ├── LoginView.vue         # Inloggen + knop Registreren
│   │   ├── RegisterView.vue      # Open registratie (zonder token)
│   │   ├── VerifyEmailView.vue   # Wacht op e-mailverificatie + nieuwe link opvragen
│   │   ├── ResetPasswordView.vue # Nieuw wachtwoord na herstel-link
│   │   ├── HomeView.vue          # Beginscherm: titel, accountmenu, streep + sectieknop (Lijstjes/Taken), beide overzichten
│   │   ├── AccountMenu.vue       # Accountmenu: Weergave, Wat is er nieuw, e-mail, Uitloggen (§8.8)
│   │   ├── WhatsNewDialog.vue    # Popup "Wat is er nieuw" na een update en vanuit het menu (§8.21)
│   │   ├── ListsOverview.vue     # Lijstenoverzicht: lijstkaarten, nieuw, slepen, verwijderen
│   │   ├── TodoListsOverview.vue # Takenoverzicht: takenlijstkaarten, nieuw, slepen, verwijderen (LST-0051)
│   │   ├── TodoListDetailView.vue # Pagina van een takenlijst: titel, `< Mijn taken`, `Overzicht | Per dag`: TaskCalendar of TasksSection (LST-0051/0088)
│   │   ├── TasksSection.vue      # Dagweergave van één takenlijst: dagkop met `Terug naar vandaag`, dag, Niet ingepland (LST-0041/0051)
│   │   ├── TaskCalendar.vue      # Kalender van één takenlijst: vijf weken, Niet ingepland, de taken van de keuze, met de tint na een synchronisatie, `Open deze dag` (LST-0086/0087)
│   │   ├── TaskRow.vue           # Taak-rij: vinkje en naam (melden `toggle`), meta, potlood (meldt `open`), twee-staps verwijderen; `handle` uit: zonder sleephandvat; `changed`: getint na een synchronisatie
│   │   ├── TaskDetailDialog.vue  # Taakdetail: naam, beschrijving, datum, lijst + tijden (LST-0042)
│   │   ├── TaskAddRow.vue        # `+ Taak toevoegen` met veld
│   │   ├── ListDetailView.vue    # Lijstweergave, items, verwijderen
│   │   ├── EditableTitle.vue     # Titel als invoerveld van een lijst en een takenlijst
│   │   ├── OverviewCard.vue      # Kaart van een overzicht, gedeeld door lijsten en takenlijsten (LST-0051)
│   │   ├── ListCard.vue          # Lijstkaart (ook als zwevende kopie, §8.15)
│   │   ├── TodoListCard.vue      # Takenlijstkaart: naam + open taken (LST-0051)
│   │   ├── OverviewCreateLink.vue # Koppeling onder de kaarten (LST-0052)
│   │   ├── OverviewEmpty.vue     # Lege staat van een overzicht (LST-0051)
│   │   ├── ItemRow.vue           # Item-rij (ook als zwevende kopie, §8.15)
│   │   ├── ConfirmDeleteDialog.vue  # Verwijderen na de titel (§8.3), ook voor een takenlijst
│   │   ├── PullToRefresh.vue     # Swipe-omlaag-indicator + touch-listeners (§8.14)
│   │   ├── ParkedChangesDialog.vue  # Niet verstuurde wijzigingen weggooien (§7.4)
│   │   ├── SyncIndicator.vue
│   │   └── *.spec.ts            # Vitest-tests staan naast de code
│   ├── composables/
│   │   ├── useAuth.ts
│   │   ├── useLists.ts
│   │   ├── useTasks.ts           # Taken: state + acties via de taak-outbox (LST-0039), per takenlijst (LST-0050)
│   │   ├── useTodoLists.ts       # Takenlijsten: state + acties via de taak-outbox (LST-0050)
│   │   ├── todoListState.ts      # Gedeelde state: bekende takenlijsten (useTodoLists + useTasks)
│   │   ├── useToday.ts           # Reactieve lokale "vandaag": middernacht + zichtbaar (§8.17)
│   │   ├── useTaskDay.ts         # Taken-sectie: getoonde dag, dag/Niet ingepland, oudere dagen (§8.18)
│   │   ├── useTaskCalendar.ts    # Kalender: getoonde vijf weken, aantallen per dag, gekozen dag of Niet ingepland (LST-0086)
│   │   ├── useChangedTint.ts     # Kalender: wat de laatste pull veranderde (`lastPull`), 2 s getint, alleen zolang hij zichtbaar is (LST-0087)
│   │   ├── useStorageNotice.ts   # Rode balk bij volle opslag, 5 s (§7.5, LST-0071)
│   │   ├── useSync.ts
│   │   ├── useParkedDialog.ts    # Staat het venster `Niet verstuurd` open? (§7.4)
│   │   ├── useArmedConfirm.ts    # Twee-staps bevestiging (§8.6)
│   │   ├── useBackNavigation.ts  # Android-terugknop: handler-stapel + minimize (§8.13)
│   │   ├── usePullToRefresh.ts   # Swipe omlaag: toestandsmachine (§8.14)
│   │   ├── useDragMove.ts        # Slepen naar zones: pointer-events + zwevende kopie (§8.15, LST-0043)
│   │   ├── useDragReorder.ts     # Herschikken binnen één container, bovenop useDragMove (§8.15)
│   │   ├── useDeepLink.ts        # Deep link: bevestiging + herstel (§8.11)
│   │   ├── useSplash.ts          # Laadscherm-timers: min. 400 ms + 3 s hydrate-vangnet (§8.7)
│   │   ├── useTheme.ts           # Weergave: voorkeur, live volgen, data-theme, theme-color, systeembalken (§8.20)
│   │   ├── useWhatsNew.ts        # Wat is er nieuw: wanneer de popup vanzelf opent, laatst geziene versie (§8.21)
│   │   └── *.spec.ts
│   ├── pwa/
│   │   └── register-sw.ts       # Service worker-registratie (PWA, §8.12)
│   └── lib/
│       ├── supabase.ts
│       ├── database.types.ts   # Centrale Supabase Database types (lists, list_items, tasks)
│       ├── urlParams.ts        # Pure URL-parser voor deep links (§8.11)
│       ├── platform.ts         # Native-detectie + redirect-doel van de mails
│       ├── validation.ts       # Wachtwoord-/e-mailvalidatie (één bron)
│       ├── taskValidation.ts   # Naam/beschrijving van een taak en titel van een takenlijst (zelfde grenzen als tasks.sql)
│       ├── localDate.ts        # Kalenderdagen `YYYY-MM-DD`: lokale datum, dagen optellen, tot middernacht
│       ├── taskWindow.ts       # Het venster van 90 dagen voor afgeronde taken op het apparaat (§7.4)
│       ├── taskSelectors.ts    # Pure selectors per takenlijst: dayOfTask, tasksForDay, unassignedTasks (§8.17)
│       ├── calendar.ts         # Kalender van een takenlijst: weken, oudste pagina, open en afgerond per dag, wat een pull veranderde (LST-0084/0087)
│       ├── openTasks.ts        # Aantal open taken per takenlijst en de tekst erbij (kaart en pagina, §8.18)
│       ├── taskDrop.ts         # Wat een drop van een taak doet (planTaskDrop) en de keuzes B/C (§8.18)
│       ├── taskFormat.ts       # Dagkop `Maandag` + `07-12`, doorgerold `04-12`, datumveld `07/12/2026`, tijdstip `07/12/2026, 14:05`, kalender `28 dec – 31 jan` en `woensdag 30 december` (eigen vormen, geen Intl)
│       ├── outbox.ts           # Pure outbox-helpers (entry, prune, retry, weggooien)
│       ├── parkedChanges.ts    # Naam en omschrijving van een geparkeerde wijziging (§7.4)
│       ├── replayQueue.ts      # Bij het starten: de wachtende operaties over de lokale kopie (LST-0089, §7.3)
│       ├── sentCopy.ts         # Bij het versturen: wat de wachtrij verlaat alsnog in de lokale kopie (LST-0096, §7.3)
│       ├── storage.ts          # Per-user storage + outbox
│       ├── idMigration.ts      # Eenmalig bij het binden: lokale ids die geen UUID zijn → UUID, met alle verwijzingen (LST-0054, §7.3)
│       ├── flushLock.ts        # Eén verzender over tabbladen: Web Locks of lease (§7.3)
│       ├── authLog.ts          # Ring buffer van auth-events (diagnose onverwacht uitloggen, §7.1)
│       ├── sync.ts             # Offline-first sync logica
│       ├── titleSize.ts        # Lettergrootte van een titel naar lengte
│       ├── errorMessages.ts    # Fout -> leesbare NL-tekst (§7.5)
│       ├── testing/            # Alleen voor specs: nep-Supabase (fakeSupabase.ts; weigert standaard niet-UUID-ids met `22P02`, ook in updates en filters; `allowNonUuidIds` zet dat uit) en dialogStub.ts (jsdom-stub voor `<dialog>`)
│       ├── theme.ts            # Weergave: voorkeur Licht/Donker/Systeem → thema, key, theme-color (§8.20)
│       ├── whatsNew.ts         # Pure parser van `### In het kort`, versies vergelijken, controle per release (§8.21)
│       ├── whatsNewData.ts     # De regels en de versie die `vite.config.ts` in de build zet (§8.21)
│       └── utils.ts
├── dist/               # Build output (Vite) — NIET handmatig bewerken
└── android/            # Capacitor Android project
```

> De legacy-bestanden (`legacy/`, `www/`, `app.js`, `supabase.config.js`, `Lijstjes.apk`) zijn in fase 4 verwijderd.

## 5. Vue 3 & TypeScript richtlijnen

- **Alleen Composition API** met `<script setup lang="ts">`. Geen Options API, geen `this`.
- Strikt Typescript: `strict: true`, geen `any` tenzij strikt noodzakelijk en goed becommentarieerd. Probeer eerst goede types.
- **TypeScript staat gepind op 5.x** (`typescript@^5.9.3`). `vue-tsc` werkt (nog) niet met TypeScript 7/native. Niet upgraden zónder te controleren dat `vue-tsc -b` blijft werken.
- Geen handmatige DOM-manipulatie (`innerHTML`, `querySelector` buiten waar absoluut nodig voor eenmalige focus). Gebruik Vue reactiviteit.
- **Unidirectionele dataflow:** props omlaag, events omhoog (`emit`).
- Componenten zijn zo klein mogelijk, verantwoordelijk voor presentatie.
- Geen Vue Router nodig (app heeft zes views: splash, login, registratie, overzicht, detail van een lijst en de pagina van een takenlijst). Schakel tussen views op basis van state (`initialized`, `user`, uitnodigingstoken, `activeListId`, `activeTodoListId`) in `App.vue`. Het overzicht heeft twee secties, Lijstjes en Taken (LST-0041): `HomeView` toont ze naast elkaar met `v-show` op `activeSection` uit `useLists`; het takenoverzicht hoort bij `HomeView`, een open takenlijst is een eigen view (`TodoListDetailView`, LST-0051).
- **Composables blijven testbaar:** `onMounted` hoort in de component die ze gebruikt, niet in de composable zelf. `useAuth` exposeert daarom `init()` en `App.vue` roept die aan.
- Toegankelijkheid: gebruik semantische HTML, `aria-*` waar van toepassing (modal/dialog), focusbeheer in dialogs.
- UI-teksten in het **Nederlands**, identifiers (vars/functies/props) in het **Engels**.
- **Geen scheidingsteken tussen twee stukken tekst** (geen middenpunt of ander teken, LST-0094): het tweede deel staat in grijs (`text-muted`) aan de rechterrand, en waar dat niet past zeg je het in woorden (`Item toegevoegd aan Boodschappen`). `src/separators.spec.ts` bewaakt het middenpunt en de bullet, zonder uitzonderingen en ook in comments: in `src`, `public`, `scripts`, `supabase`, `index.html`, de configuratie en de Android-bron.
- Ids altijd via `createId()` (`lib/utils.ts`): een UUID v4, want elke id-kolom is `uuid`. `crypto.randomUUID()` bestaat alleen in een secure context (https/localhost); op een http-adres op het LAN valt `createId()` terug op `crypto.getRandomValues` (LST-0054).

## 6. Omgevingsvariabelen

Supabase-config gaat **niet** meer via `window.*`, maar via Vite env vars.

- `.env.example` bevat:
  ```env
  VITE_SUPABASE_URL=
  VITE_SUPABASE_ANON_KEY=
  ```
- `.env` wordt lokaal gebruikt (niet gecommit). Secrets nooit in code.
- `src/env.d.ts` type `import.meta.env` (Vite types).
- `src/lib/supabase.ts` leest uit `import.meta.env.VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY`.
- **Regel:** geen CDN `<script src="...supabase-js...">` in `index.html`. Importeer Supabase via `@supabase/supabase-js` (npm dependency). Zo werkt de build offline correct in de Android WebView.
- **E-mailverificatie heeft geen env-var nodig**: Supabase verstuurt de bevestigingsmail en de server-side grendel (`is_email_confirmed()`) zit in Postgres (§7.6).

## 7. Data, security & offline-first

### 7.1 Kernprincipes

- **Per-user cache.** Elke `localStorage`-key is **per `userId`**: `lijstjes:data:<userId>`, `lijstjes:queue:<userId>`, `lijstjes:sync:<userId>`, `lijstjes:view:<userId>` (laatst bezochte pagina en sectie, §8.13), `lijstjes:todo-tab:<userId>` (laatst gebruikte weergave van een takenlijst, §8.13) en `lijstjes:flush-lease:<userId>` (verzendslot zonder Web Locks, §7.3). Taken (LST-0039) hebben vier **eigen** keys: `lijstjes:tasks:<userId>` (cache), `lijstjes:tasks-partial:<userId>` (staat er alleen als die cache is geschreven vóór de taken ooit zijn opgehaald, LST-0077; zie `tasksKnown`, §8.18), `lijstjes:task-queue:<userId>` (taak-outbox) en `lijstjes:task-sync:<userId>` (sync-meta van de taakwachtrij, alleen diagnose). Takenlijsten (LST-0050) hebben een eigen cache-key, `lijstjes:todo-lists:<userId>`; hun operaties staan in de taakwachtrij (§7.3). Een oudere app-versie leest of schrijft die nooit: in de gedeelde lijstenwachtrij zou hij een onbekend operatietype als verstuurd weggooien, en de gedeelde sync-meta overschrijft hij bij elke flush. De laatst geziene versie van "Wat is er nieuw" staat in `lijstjes:whats-new:<userId>` (LST-0082, §8.21). `clearUserData` wist ze mee. **Nooit** een globale key zonder userId (twee uitzonderingen: de auth-diagnoselog zonder persoonsgegevens, hieronder, en `lijstjes:theme`, de Weergave van dit toestel (§8.20): het inlogscherm en de eerste paint komen vóór een gebruiker bekend is; uitloggen wist hem niet). Bij uitloggen door de gebruiker wordt alle state van die sessie geleegd; bij een onvrijwillig sessie-einde blijven cache en outbox bewust staan (hieronder).
- **Server als gedeelde bron, client offline-first.** Wijzigingen gaan eerst naar de lokale cache + een operationele outbox (queue). Sync pusht de outbox naar Supabase in order.
- **Nooit bulk-wipe naar server.** `syncToSupabase()` in de oude code deed `DELETE` van alle lijsten van de gebruiker en her-insertte alles — dat is de oorzaak van het cross-user datalek. **Deze destructieve bulk-sync wordt niet overgenomen.** Gebruik per-entiteit operaties (create/update/delete) vanuit de outbox.
- **Defense in depth:** queries filteren **expliciet** op `owner_id = auth.uid()` waar mogelijk, en RLS blijft tweede beveiligingslaag (zoals in `supabase/schema.sql`).
- **Cross-user isolatie:** bij wisselen van gebruiker wordt de cache van de vorige gebruiker nooit gelezen of gemengd. LocalStorage wordt per-user gescheiden.
- **Leeg account na uitloggen:** `lists`, `activeListId`, outbox en alle per-user keys worden gewist bij `signOut()` (uitloggen door de gebruiker; zie de uitzondering hieronder). Geen voorbeelddata wordt automatisch geladen voor ingelogde gebruikers (zie sectie 8).
- **Alleen een uitlog-actie van de gebruiker wist de per-user keys.** Eindigt de sessie buiten hem om (`SIGNED_OUT` zonder `signOut()`: refresh-token geweigerd, sessielimiet, opslag gewist, uitgelogd in een ander tabblad), dan wist `App.vue` alleen de in-memory state (`reset({ keepStoredData: true })`); cache en outbox blijven per `userId` staan en worden bij de volgende login van dezelfde gebruiker gesynchroniseerd. Een andere gebruiker leest ze nooit (keys zijn per `userId`). Of het uitloggen van de gebruiker kwam, houdt `useAuth` bij (`wasLastSignOutUserInitiated()`); bij twijfel blijven de gegevens staan.
- **Een verlopen sessie is niet uitgelogd (LST-0132).** Wie de gebruiker is, komt bij de start uit de sessie op dit apparaat (`storedUser()`), zonder op de inlogserver te wachten: verversen duurt zonder verbinding zo'n 25 s. Pas bij `SIGNED_OUT` of zonder leesbare sessie volgt het inlogscherm; requests wachten intussen op een geldige sessie (§7.3) en na het verversen gaat de sync vanzelf verder (`resumeSync()`).
- **Alleen een echte weigering beëindigt de sessie (LST-0134):** een 4xx in JSON op het verversen, behalve 408, 409, 425 en 429. Elke andere fout geldt als storing (`fetchWithSession`), want supabase-js logt anders ook uit bij te veel verzoeken of op de inlogpagina van een wifi-netwerk.
- **Uitloggen wist de sessie altijd van dit apparaat (LST-0133),** ook zonder inlogserver en na hooguit 3 s (`endSession()`), anders is de volgende start weer ingelogd. Roep daarom nooit rechtstreeks `supabase.auth.signOut()` aan. De app leest en wist hiervoor de opslag van supabase-js zelf, alleen in `lib/supabase.ts`; de sleutel moet die van supabase-js blijven, anders is iedereen na een update uitgelogd (`supabase.spec.ts` bewaakt dat).
- **Auth-diagnose:** `useAuth` logt elk `onAuthStateChange`-event (naam, tijdstip, `userInitiated`) in een ring buffer van de laatste 20 in `localStorage` (`lijstjes:authlog`, `lib/authLog.ts`; bewust de enige globale key: geen tokens, e-mail of id's). Een mislukte lokale id-reparatie (§7.3, LST-0054) komt er ook in, als `ID_MIGRATION_FAILED` (LST-0058). Uitlezen in de console: `lijstjesAuthLog()`. In dev komt een onvrijwillige `SIGNED_OUT` ook als `console.warn`.

### 7.2 Database types

- `src/lib/database.types.ts` definieert het `Database` type voor Supabase (tabellen `lists`, `list_items`, `todo_lists` en `tasks`, inclusief relaties, en de functies `reorder_items`/`reorder_lists` uit `supabase/reorder.sql` en `reorder_tasks`/`reorder_todo_lists` uit `supabase/tasks.sql`). Gebruik deze types in alle Supabase-calls (`from<'lists'>`, etc.) voor end-to-end type safety.
- Het uitnodigingssysteem (`invites`, `invite_claims`, `claim_invite`) is **verwijderd**; die types bestaan niet meer.
- Domeinmodellen (`List`, `ListItem`, `Task`, `TodoList`) in `src/types/app.ts` — gescheiden van DB-shape waar zinvol.

### 7.3 Outbox (operation queue)

- Outbox bevat operations in **FIFO**-volgorde, per user: voor lijsten `type ListOutboxEntry = CreateList | UpdateList | DeleteList | CreateItem | UpdateItem | DeleteItem | ReorderLists | ReorderItems`, plus de taakoperaties hieronder in een eigen wachtrij (discriminated union `OutboxEntry` in `src/types/sync.ts`).
- **Taken: een tweede wachtrij (LST-0039).** `task.create`, `task.update`, `task.delete` en `task.reorder` staan in `lijstjes:task-queue:<userId>` (§7.1), niet in de lijstenwachtrij. Ze gaan door **dezelfde engine** (`flushOutbox(…, { queue: "tasks" })`): samenvoegen, bundelen, idempotente creates (`tasks_pkey`), parkeren, timeouts. `useSync` verstuurt beide binnen **één** verzendslot: eerst de lijsten, dan de taken. FIFO geldt per wachtrij; een fout in de ene houdt de andere niet op, en elke wachtrij laat alleen zijn **eigen** pull wachten. De pill, de wachtrijlengte en het uitloggen (`flushBeforeSignOut`) tellen beide wachtrijen.
  - `task.update` schrijft de hele bewerkbare rij (`todo_list_id`, naam, beschrijving, `planned_date`, `position`, `completed_at`, `completed_on`, `updated_at`), op `id` én `owner_id`; `task.delete` net zo. Het apparaat zet alle tijden: `created_at`/`updated_at` bij elke wijziging; afvinken zet `completed_at` (ISO) en `completed_on` (de **lokale** datum van het apparaat, nooit uit UTC afgeleid); uitvinken wist beide (de pair-check van `tasks.sql`). Een `task.reorder` zet alleen `position` (via `reorder_tasks`, met dezelfde terugval per rij als `reorder_lists`) en laat `updated_at` staan. Een opgegeven `position` moet een geheel getal binnen `integer` zijn.
  - **Samenvoegen:** zoals items. Een `task.reorder` noemt een deel van de taken (één dag, of Niet ingepland); hij vervangt alleen een eerdere, nog niet geprobeerde `task.reorder` waarvan hij **alle** ids noemt. Twee reorders van verschillende of deels overlappende groepen blijven allebei staan. Een wijziging van een nieuwe taak gaat op in de `task.create`; noemt een `task.reorder` ertussen de taak, dan schuift de create naar de plek van de wijziging, zodat de laatst gekozen plek wint (LST-0099). De reorders die hij zo passeert, krijgen op zijn plek meteen `SENT_PLACE`, ook als ze al geprobeerd zijn: komt de create aan maar het antwoord niet, dan verandert de herhaalde create niets meer, en zou zo'n reorder de oude plek terugzetten (LST-0143). Wacht een `task.reorder` en gaat een nieuwere create of wijziging van een van zijn taken eerder weg, dan komt op die plek in de reorder `SENT_PLACE`, een id dat de server overslaat, in dezelfde schrijfactie waarin het verstuurde uit de wachtrij gaat (`withoutSent`). Zo zet de reorder de oude plek niet terug (LST-0131). `SENT_PLACE` telt niet mee bij wachten en samenvoegen.
  - **Bundelen:** opeenvolgende `task.create` als één upsert, opeenvolgende `task.delete` als één `delete().in("id", ids).eq("owner_id", …)`.
  - **Validatie vóór de outbox** (`lib/taskValidation.ts`): naam 1–160 tekens (getrimd), beschrijving hooguit 2000 (leeg wordt `null`), geteld in code points zoals `char_length`. Zo weigert de server een geldige operatie nooit.
  - **Takenlijsten in de taakwachtrij (LST-0050).** `todo_list.create`, `todo_list.update` (titel en `updated_at`), `todo_list.delete` en `todo_list.reorder` (via `reorder_todo_lists`, met dezelfde terugval per rij) staan in **dezelfde** taakwachtrij, niet in een eigen. Waarom: FIFO stuurt een lijst zo altijd vóór de `task.create` van een taak erin, en een verhuizing van een taak (`task.update` met een andere `todo_list_id`) vóór de `todo_list.delete` van zijn oude lijst, zonder volgorderegels tussen wachtrijen. De regel voor oude versies blijft gelden: een uitgebrachte versie (t/m 1.5.1) leest `task-queue` nooit, en elke versie die hem wél leest (LST-0039 en later) parkeert een onbekend type (`UNKNOWN_OPERATION_CODE`) in plaats van hem weg te gooien. `task.create`/`task.update` schrijven `todo_list_id`; een taak verhuizen is dus gewoon een `task.update`. Een `task.reorder` draagt zijn `todoListId`.
    - **Samenvoegen:** takenlijsten zoals lijsten (aangemaakt en hernoemd → één `todo_list.create`; aangemaakt en weer verwijderd → beide weg; meerdere `todo_list.reorder` → alleen de laatste). Een `task.reorder` vervangt alleen een eerdere van **dezelfde** lijst die hij helemaal dekt.
    - **Wachten achter een geparkeerde operatie:** een taakoperatie hangt ook af van zijn lijst (`todo:<id>`), en `task.reorder` per lijst (`order:tasks:<id>`).
    - **Lijst verwijderen** (`useTodoLists.deleteTodoList`) haalt de taken van die lijst lokaal weg (`useTasks.removeTasksOfList`, ook uit `olderDays`) en schrapt met `pruneQueueForTodoList` de operaties van de lijst, de reorders van zijn taken en de wijzigingen van de taken die **nu** in de lijst staan (ook geparkeerde); daarna één `todo_list.delete`. Een taak die het geheugen in geen enkele lijst kent maar de wachtrij wel (na een herstart: afgerond vóór het venster van 90 dagen) telt mee als zijn laatste wachtende wijziging hem in deze lijst zet én er een van hem geparkeerd is of bij de laatste poging geweigerd (`refusedQueueOnlyTaskIds`, `wasRefused`; een tijdelijke fout zet de telling op 0); anders wacht de delete achter die weigering zolang die duurt (LST-0111). Is er nog niets geweigerd, dan blijft de wijziging staan: ze kan van een ander tabblad zijn dat de taak nog verhuist, en zonder die wijziging neemt de cascade hem mee. Weigert de server haar daarna alsnog, dan wacht de delete tot dat ophoudt. De server verwijdert de taken mee (cascade), maar alleen die daar al in de lijst staan. Een taak die er met een **wachtende** wijziging heen verhuisde, krijgt daarom een eigen `task.delete` vóór de `todo_list.delete` (LST-0093); een taak met alleen een andere wachtende wijziging niet, want die kan op een ander apparaat al verhuisd zijn. Het verschil komt uit `fromTodoListId` op `task.update`: de lijst waar de taak vóór de wijziging stond, bij samenvoegen die van de eerste. Ontbreekt hij (oudere wachtrij), dan telt de vorige wachtende operatie van de taak; is die er niet, dan komt er geen `task.delete`. Samenvoegen met zo'n oudere wijziging laat de herkomst onbekend, ook als de nieuwere hem wel wist: de taak komt dan hooguit terug, hij raakt nooit kwijt. Een `task.create` die al met zijn verhuizing is samengevoegd heeft geen herkomst; staat de taak in de opgeslagen kopie nog in een andere lijst (volle opslag), dan krijgt hij ook een `task.delete`. Een taak die volgens de wachtrij naar een andere lijst gaat (eerder verhuisd, of in een ander tabblad), houdt zijn operaties. FIFO stuurt die verhuizing vóór de delete, maar niet als hij geparkeerd is (de run gaat dan verder); daarom draagt `todo_list.delete` `waitForTaskIds` (de taken met een wachtende create/update op dat moment, behalve die met een `task.delete`) en wacht hij achter hun `task:<id>`. Wijzigt zo'n taak daarna nog eens, dan houdt `compactOutbox` de delete ná de samengevoegde `task.update` (LST-0092).
    - **Alleen een bekende lijst:** `addTask` en `updateTask({ todoListId })` weigeren een lijst die het apparaat niet kent (`TASK_LIST_REQUIRED`); de server zou de operatie blijvend weigeren en de taak bestond dan alleen hier. De bekende lijsten staan in `composables/todoListState.ts`, gedeeld door `useTodoLists` en `useTasks` (geen circulaire import).
    - **Posities zijn per lijst:** een nieuwe of verhuisde taak komt achteraan in zijn lijst (`max + 1` daar); een verhuisde taak houdt zijn datum.
    - **Oude dev-gegevens:** `Task` heeft een verplichte `todoListId`; een taken-cache van vóór LST-0050 is daardoor ongeldig en laadt leeg. Een nog wachtende `task.create` zonder lijst weigert de server (`23502`) en wordt geparkeerd, nooit weggegooid. Er is niets uitgebracht, dus geen migratiecode.
  - **Zonder `tasks`- of `todo_lists`-tabel (deploy-gat).** Is `supabase/tasks.sql` (of zijn LST-0050-versie met `todo_lists`) nog niet uitgevoerd (`PGRST205`/`42P01`), dan stopt de taak-run bij de eerste taakoperatie **zonder iets te markeren** (ook `SENDING` gaat er weer af, LST-0109): geen poging, geen weigering, nooit parkeren, geen fout en geen retry-lus (één request per flush; elke volgende flush en volledige sync probeert het weer). De taak- en takenlijsten-pull worden stil overgeslagen. De lijsten merken er niets van. Zie §7.4 voor de pill.
- **Een onbekend operatietype telt nooit als verstuurd** (LST-0039). `applyToClient` geeft voor een type dat deze versie niet kent een weigering zonder request (`UNKNOWN_OPERATION_CODE`, permanent): hij blijft in de wachtrij en wordt na `PARK_AFTER_ATTEMPTS` keer geparkeerd. Vroeger telde hij als gelukt en verdween hij stil.
- Elke operatie heeft een unieke `opId`, `timestamp`, en bevat genoeg data om idempotent te kunnen verwerken.
- Sync probeert operations één voor één of in logische batches, handelt fouten netjes af (retry met backoff), markeert failed operations met `error` + `attempts`, en toont deze in de UI (sync-status).
- Na een run, en meestal al vlak vóór elk volgend request (LST-0109), haalt `flushOutbox` **alleen de verstuurde operaties** uit de wachtrij, vanuit de wachtrij zoals die op dat moment is: wat tijdens het versturen is toegevoegd blijft staan, en een al verstuurde operatie komt nooit terug (anders wordt hij bij de retry dubbel verstuurd). Lokale state blijft de bron totdat server bevestigt waar nodig.
- **De app kan tijdens het versturen dichtgaan (LST-0109).** Daarom klopt de opgeslagen wachtrij vóór elk request (`prepare` in `flushOutbox`): wat al verstuurd is, is eruit (behalve als de kopie achterloopt, zie hieronder), en de creates en verhuizingen van dit request zijn gemerkt als `SENDING` ("misschien aangekomen"; `needsMarker`). Zo vouwt `compactOutbox` er na een herstart niets in en schrapt hij ze niet (behalve als het item of de taak daarna verwijderd is, zie hieronder). Een **create**, omdat een herhaalde create niets meer verandert op de server: wat erin gevouwen is, komt nooit aan. Een **`task.update` die van takenlijst wisselt** (of met onbekende herkomst, oudere wachtrij), omdat hij na samenvoegen met de weg terug nooit weg lijkt te zijn geweest: gaat zijn lijst dan weg, dan komt er geen `task.delete` en staat de taak op de server nog in de andere lijst (LST-0118). Al het andere doet bij een tweede keer versturen gewoon zijn werk en krijgt geen merkteken.
  - **Taak daarna verwijderd (LST-0118):** dan vervalt een verhuizing die alleen het merkteken heeft; de `task.delete` gaat op id en werkt in elke lijst. Bleef ze staan en weigert de server haar, dan zou de delete erachter blijven wachten. Is ze al een keer geweigerd, dan wacht de delete wel (LST-0114).
  - **Bekende grens (LST-0118):** ging de app dicht tijdens een verhuizing, en is de nieuwe lijst op de server weg als ze opnieuw gaat (verwijderd op een ander apparaat; of hier, met een volle opslag en nog eens dicht vlak nadat die verwijdering aankwam), dan weigert de server haar tot ze geparkeerd is, en wacht een latere wijziging van die taak erachter. Dat is hetzelfde als na een mislukte poging met de app open; de taak blijft op het scherm staan.
  - **Het merkteken** is een lege `lastError` met `attempts` 0: korter dan `null`, dus het past ook als de opslag vol is. Vergelijk `lastError` nooit zelf; `SENDING` en `NOT_SENT` zetten het, `mayHaveArrived` (samenvoegen, schrappen) en `hasFailed` (pill; het merkteken is geen fout) lezen het. Weigert de server het hele request (ontbrekende tabel, of een bundel met een duplicaat), dan gaat het merkteken van deze run er weer af. Weigert hij de operatie zelf, dan telt en parkeert die als elke andere.
  - **Kosten:** hooguit één keer de wachtrij schrijven per request, en niets als er niets verandert (één wijziging die geen create of verhuizing is). Tijdens de run schrijft hij nooit de kopie: loopt die achter (volle opslag), dan blijft het verstuurde tot het eind in de wachtrij staan, zodat er ruimte is om op te slaan wat er mislukt. Past de wachtrij niet, dan gaat de korte stand erin (LST-0119, hieronder), met het merkteken; past ook die niet, dan blijft de vorige wachtrij staan. Het versturen gaat door.
  - **Een mislukte poging telt ook met een volle opslag (LST-0119).** Past aan het eind de volledige stand (`attempts`, `rejections`, `lastError`, `lastCode`, `parkedAt`) niet, of is er daardoor geen plek voor de kopie, dan bewaart `takeOutSent` de korte (`shortState`): nooit langer dan wat er al stond. `attempts` telt door (van 9 naar 10 niet: de backoff is dan al maximaal), `rejections` gaat alleen terug, tekst en code blijven zoals ze waren. Het merkteken `SENDING` past altijd (ook vlak vóór een request, in `prepare`); weghalen niet, dus na een weigering kan het blijven staan: de veilige kant. Het verstuurde is er dan altijd uit, en de retry volgt met backoff. Voeg je een veld aan de stand toe, houd `shortState` dan even kort.
  - **Is de wachtrij tijdens de run gewist** (uitloggen, een ander tabblad; LST-0058), dan stopt de run vóór het volgende request en wordt er niets opnieuw aangemaakt.
- **Versturen 30 s na de laatste wijziging** (`FLUSH_DEBOUNCE_MS` in `useSync`), om verkeer te sparen: elke mutatie (`markDirty`) start de timer opnieuw, zodat een reeks wijzigingen samen vertrekt. Bij doorlopend bewerken wordt er uiterlijk **2 min** na de eerste nog niet verstuurde wijziging toch verstuurd (`MAX_FLUSH_WAIT_MS`). Meteen versturen (de timer vervalt): de pill en de swipe (volledige sync), het `online`-event, de app naar de achtergrond (`visibilitychange` → `hidden`, `flushNow`, best effort) en uitloggen.
- **Uitloggen door de gebruiker wist de outbox** (§7.1; een onvrijwillig sessie-einde niet), dus `AccountMenu` roept eerst `flushBeforeSignOut()` aan. Blijven er wijzigingen achter (offline of fout), dan wordt `Uitloggen` gewapend volgens §8.6 (`Toch uitloggen`, met de melding `Niet alle wijzigingen zijn verstuurd. Ze gaan verloren als je nu uitlogt.`); pas de tweede klik logt uit. Menu sluiten heft de bevestiging op.
- **Samenvoegen vóór het versturen** (`compactOutbox` in `lib/outbox.ts`, aangeroepen aan het begin van `flushOutbox`): item aangemaakt en daarna gewijzigd → één `item.create` met de eindstand; meerdere updates van één item → alleen de laatste; aangemaakt en weer verwijderd → beide weg; lijst aangemaakt en hernoemd → één `list.create`; meerdere reorders van één lijst (of van de lijstvolgorde) → alleen de laatste, op de plek van de laatste. **Alleen nog nooit geprobeerde operaties** worden samengevoegd of geschrapt: een gefaalde operatie kan na een timeout tóch op de server zijn aangekomen, een create of verhuizing met `SENDING` ook (LST-0109, LST-0118), en blijft ongemoeid (alleen een `todo_list.delete` kan ook dan naar achteren schuiven, zie _Lijst verwijderen_; LST-0092; een `task.reorder` kan ook dan `SENT_PLACE` krijgen, LST-0143; een verhuizing met alleen het merkteken vervalt als de taak daarna verwijderd is, LST-0118; en een create vervalt als het item of de taak daarna verwijderd is, zie hieronder). De samengevoegde wachtrij wordt meteen opgeslagen.
  - **Verwijderd na een al geprobeerde create (LST-0106, LST-0129):** de `item.delete` of `task.delete` vervangt de create, ook een geweigerde of geparkeerde, met alles wat er van dat id nog achter wacht. De delete zelf gaat altijd weg, want de create kan toch zijn aangekomen; is dat niet zo, dan verwijdert hij niets en telt hij als verstuurd. Bleef de create staan en weigert de server hem blijvend, dan zou de delete er eeuwig achter wachten en bleef de pill rood. Zonder create in de wachtrij verandert er niets: een delete achter een geweigerde wijziging wacht (LST-0114). **Bekende grens:** een create-request dat nog onderweg is (ook na een timeout) en pas ná de delete aankomt, zet het item of de taak terug.
- **Gebundelde requests** (`nextBatch` in `lib/outbox.ts`, FIFO blijft gelden): opeenvolgende `item.create` gaan als één insert met alle rijen, opeenvolgende `item.delete` van dezelfde lijst als één `delete().in("id", ids).eq("list_id", …)` — altijd met id-filter, dus nooit een bulk-wipe. Hooguit `MAX_BATCH_SIZE` (100) per bundel; al het andere gaat alleen. Een operatie die de **server** blijvend weigerde (`isPermanentError` op `lastCode`, bv. duplicaat of geen toegang) gaat voortaan alleen; na een netwerkfout, timeout of andere tijdelijke fout (ook zonder code) mag hij weer mee in een bundel (LST-0058: op foutcode, niet op de tekst). Mislukt een bundel, dan worden al zijn operaties gemarkeerd en opnieuw geprobeerd met backoff (uitzondering: een duplicaat, zie hieronder).
- **Creates zijn idempotent.** Een create kan na een timeout, een gekilde app of een tweede tabblad tóch al op de server staan, en wordt dan opnieuw verstuurd. `list.create` en `item.create` (los en gebundeld) gaan daarom als `upsert(…, { onConflict: "id", ignoreDuplicates: true })` (`ON CONFLICT (id) DO NOTHING`): bestaat de rij al, dan slaagt de create zonder hem te overschrijven (ook de titel van een lijst niet). `list.create` stuurt altijd `owner_id` van de huidige gebruiker mee.
- **Duplicaat = gelukt.** Antwoordt de server toch `23505` op de primary key (`lists_pkey`/`list_items_pkey`) van een create, dan telt die create als verstuurd; zo herstelt een wachtrij die daarop vastliep bij de volgende sync. Mislukt een gebundelde insert op `23505`, dan worden de rijen los opnieuw verstuurd: alleen de echte duplicaten vallen weg, de rest komt aan. Andere fouten (netwerk, RLS, FK, `23505` op een andere constraint) blijven gewoon gemarkeerd; een operatie die de server blijvend weigert wordt nooit automatisch weggegooid (zie _Parkeren_ hieronder); alleen een verwijdering door de gebruiker zelf vervangt haar. Geen nieuwe UI-tekst.
- **Parkeren van blijvend geweigerde operaties (#10).** Eén operatie die de server blijvend weigert mag niet de hele wachtrij ophouden. `isPermanentError` (`lib/outbox.ts`) deelt de foutcode in: **permanent** zijn de Postgres-klassen `22`, `23` (bv. `23503` FK), `42` (bv. `42501` RLS) en `P0`, en PostgREST `PGRST1xx`/`PGRST2xx`; **tijdelijk** zijn netwerk/timeout (geen code), `PGRST0xx` (geen databaseverbinding), `PGRST3xx` (JWT verlopen: na het verversen van de sessie lukt het weer) en alles wat we niet kennen. Weigert de server een operatie die **alleen** verstuurd werd blijvend, dan telt dat als weigering (`rejections`); een tijdelijke fout zet de telling terug op 0 en een mislukte bundel telt niet. Na `PARK_AFTER_ATTEMPTS` (3) weigeringen op rij wordt ze **geparkeerd**: `parkedAt` (ISO) wordt gezet en ze blijft in dezelfde outbox staan (`lijstjes:queue:<userId>`), met `attempts`, `rejections`, `lastError` en `lastCode` (de foutcode, alleen voor diagnose, nooit tonen). Faalt een geparkeerde operatie later alleen door de verbinding, dan blijven `lastError`/`lastCode` van de weigering staan. De app gooit haar nooit zelf weg; alleen de gebruiker kan dat (_Weggooien_ hieronder, of door het ding zelf te verwijderen: _Samenvoegen_). Uit een mislukte bundel wordt nooit geparkeerd (de schuldige rij is onbekend; de rijen gaan daarna los). De run gaat daarna door met de rest; een gewone (tijdelijke of nog niet parkeerbare) fout stopt de run zoals altijd (FIFO).
  - **Wat ervan afhangt wacht** (`readyEntries`, niet opgeslagen maar per run berekend): latere operaties op hetzelfde item (niet de delete achter een create: die vervangt hem, LST-0106), alles van een lijst waarvan een `list.create`/`list.update`/`list.delete` geparkeerd is, en reorders die een geparkeerd item of een geparkeerde lijst noemen of achter een geparkeerde reorder van dezelfde lijst staan. Ze gaan nooit blind de deur uit en gaan vanzelf mee zodra de geparkeerde operatie lukt.
  - **Opnieuw proberen:** geparkeerde operaties gaan niet mee in de automatische flush en de backoff (`nextRetryAttempt` telt ze niet mee; geen retry-lus). Elke volledige sync (`syncWithServer`: `Probeer opnieuw` in het venster van de pill (§7.4), de swipe, terugkeren naar de app, opstarten) en `flushBeforeSignOut` probeert ze elk één keer opnieuw (`flushOutbox(…, { retryParked: true })`). Lukt het niet, dan blijven ze geparkeerd en gaat de rest door. Een run waarna nog geparkeerde operaties over zijn, is geen schone sync: `lastSyncedAt` blijft staan en de reden van de eerste geparkeerde komt in de sync-meta (`lastError`). Een tijdelijk probleem dat als permanente code binnenkomt (bv. een ontbrekende kolom tijdens een deploy, klasse `42`) parkeert ook, maar herstelt bij de volgende volledige sync.
  - **Pill en uitloggen:** een geparkeerde operatie telt als gefaald, dus de pill blijft rood (`Fout bij synchroniseren`) zolang er een is. Ze zit in de outbox, dus uitloggen ziet haar als niet-verstuurde wijziging en wapent `Toch uitloggen`.
  - **Pull rond geparkeerde operaties (LST-0059, keuze van de eigenaar):** staan er in een wachtrij alleen nog geparkeerde operaties en wat erachter wacht (`pinnedKeys` in `lib/outbox.ts`: `null` zodra er nog iets verstuurd kan worden), dan loopt zijn pull wél. De server wint, behalve voor de **vastgezette sleutels** (`blockKeys` van die operaties: `item:`, `list:`, `task:`, `todo:`, `order:…`): daar blijft de lokale versie staan tot de operatie lukt, ook een lokaal verwijderde (komt niet terug) of een lokaal nieuwe (blijft staan). Een wachtende herschikking houdt de lokale volgorde van zijn groep. Taken uit een lokaal verwijderde takenlijst met een vastgezette `todo:`-sleutel komen niet terug. Het samenvoegen staat in `lib/pullMerge.ts` (`mergeLists`, `mergeTasks`, `mergeTodoLists`); een id dat alleen aan één kant staat komt na zijn voorganger daar. Zo bevriest één geparkeerde taak ook de takenlijsten niet meer (gedeelde wachtrij). Geen nieuwe UI; de pill blijft rood en het sync-tijdstip blijft staan zolang er een geparkeerde is.
  - **Weggooien door de gebruiker (LST-0070):** `discardParked(opId)` in `useSync` haalt een geparkeerde operatie uit haar wachtrij (`discardEntry` in `lib/outbox.ts`) en doet daarna een volledige sync. Zonder operatie zijn haar sleutels niet meer vastgezet, dus de pull zet de versie van de server terug: een gewijzigd item gaat terug, een nieuw verdwijnt, een verwijderd komt terug. Offline gaat de operatie meteen weg en komt de serverversie bij de volgende sync. Wat alleen op dit apparaat bestond (een geweigerde create en wat erin zat, `discardedCreations`) verdwijnt altijd meteen, ook offline. Een lopende flush leest de wachtrij vóór elk request opnieuw: wat intussen weggegooid is, gaat de deur niet meer uit. Lukt een geparkeerde operatie in die flush alsnog, dan gaat ze meteen uit de opslag (niet pas na de run), zodat weggooien niet meer meeneemt wat erachter wacht. Een taak die naar een weggegooide nieuwe takenlijst verhuisd was en van wie nog een eerdere wijziging wacht, krijgt lokaal die stand terug.
    - **Wat meegaat:** bij een geweigerde create alles wat erachter wacht op dat item, die taak of die (taken)lijst, anders wordt het daarna ook geweigerd. Een nieuwe taak die intussen naar een andere takenlijst verhuisde blijft: haar verhuizing wordt een `task.create` (kwam ze daarna weer terug, dan gaat ze mee). Bij een update ook latere updates van hetzelfde ding (die schrijven de hele rij), maar niet een latere delete. Verdwijnt zo de verhuizing van een taak uit een intussen verwijderde takenlijst, dan vervalt ook de wachtende `todo_list.delete` van die lijst: ze komt terug met de taak erin, en de server verwijdert niets (keuze van de eigenaar). `fromTodoListId` op `task.update` onthoudt daarvoor waar de taak vandaan komt, ook door `compactOutbox` heen; ontbreekt het (oudere wachtrij), dan vervalt elke delete die op de taak wacht. Bij een delete, een reorder of een onbekend type alleen de operatie zelf. Een reorder van andere lijsten of taken die een weggegooid id noemt, blijft staan; de server slaat onbekende ids over.
    - **Ook wat geen scherm toont:** een geparkeerde wijziging van een item of taak waarvan de lijst op een ander apparaat verwijderd is, staat gewoon in het venster; weggooien haalt ook de achtergebleven taak uit de cache.
    - Na het weggooien laadt `useTasks` de geopende oudere dagen (`olderDays`) opnieuw; die vallen buiten de pull. Mislukt dat, dan is de pill rood en probeert de volgende sync het weer.
  - **Samenvoegen:** een geparkeerde operatie is gefaald en wordt dus nooit samengevoegd (zie hierboven). **Item of taak verwijderen** vervangt wel een geparkeerde create en wat er van dat id achter wacht (LST-0106, LST-0129). **Lijst verwijderen** haalt nog steeds alle operaties van die lijst uit de wachtrij, ook geparkeerde (`pruneQueueForList`): de verwijdering door de gebruiker zelf vervangt ze. Alleen een wachtende volgorde van de lijsten (`list.reorder`) blijft staan, zonder de verwijderde lijst en met haar pogingen en parkeerstatus; noemt ze daarna nog hooguit één lijst, dan vervalt ze (LST-0097).
  - **Geen migratie nodig:** `parkedAt` en `lastCode` zijn optioneel; een opgeslagen wachtrij van vóór #10 laadt ongewijzigd.
  - **Lokale id-reparatie (LST-0054):** `bindSyncUser` roept eerst `migrateLocalIds` aan (`lib/idMigration.ts`). Elk id dat geen UUID is (gemaakt op een http-adres, vóór de fix van `createId`) krijgt een nieuwe UUID in de caches, beide wachtrijen en de laatst bezochte pagina, met alle verwijzingen mee. Een herschreven entry krijgt een schone pogingstatus (niet meer geparkeerd); andere entries blijven ongemoeid. Alles of niets, en idempotent. Mislukt hij (bv. een volle opslag), dan gaat het binden gewoon door en komt `ID_MIGRATION_FAILED` in de auth-diagnoselog (§7.1); de volgende start probeert het opnieuw.
- **Starten: kopie plus wachtrij (LST-0089).** Een wijziging gaat eerst in de wachtrij en dan in de lokale kopie; past de kopie niet (volle opslag, §7.5), dan loopt die achter. `hydrate` (`useLists`) en `bind` (`useTasks`, `useTodoLists`) leggen daarom de wachtende operaties over de kopie (`lib/replayQueue.ts`), vóór de laatst bezochte pagina wordt hersteld. Anders toont de app de oude stand, en stuurt de volgende wijziging de hele rij met de oude waarden mee.
  - Ook geparkeerde operaties en wat erachter wacht tellen mee: ze stonden al op het scherm. Een kopie die bij is, verandert niet.
  - Een verwijdering wint altijd. Ontbreekt een item, taak of takenlijst in de kopie, dan komt hij erbij (de operatie draagt de hele rij); een item waarvan de lijst weg is, verandert niets. Een ontbrekende taak die vóór het venster van 90 dagen is afgerond (§7.4), komt er niet bij: die hoort niet in de kopie.
  - Een ontbrekende lijst of takenlijst komt bovenaan, maar onder de lijsten daar die later gemaakt zijn (`putNew`, LST-0127); bekende grens: loopt de klok van het apparaat achter op de server of op een ander apparaat, of is hij teruggezet, dan kan die plek te laag zijn.
  - Er wordt niets opgeslagen en de wachtrij blijft zoals hij is, dus starten werkt ook met een volle opslag. Een onleesbare of onbekende operatie wordt overgeslagen.
  - `listsKnown` en `todoListsKnown` gaan alleen over de kopie en de pull; de wachtrij maakt ze niet waar.
  - **Nieuw type operatie?** Voeg het ook toe in `replayQueue.ts` (`isReadable` en de functie van die soort) en in `replayQueue.spec.ts`.
- **Wat de wachtrij verlaat, komt in de kopie (LST-0096).** Verstuurd, of weggevallen in `compactOutbox`: daarna weet alleen de kopie het nog. `flushOutbox` zet die operaties er daarom alsnog in als de kopie achterloopt (`keepInCopy` in `lib/sentCopy.ts`), ná het opslaan van de kortere wachtrij en vóór de meta (best effort: een oud sync-tijdstip is minder erg dan een kopie die achterloopt, LST-0122). Is er geen plek, dan wijkt eerst de reden van wat mislukt is (`shortState`, hierboven). Is de kopie bij of al verder, dan wordt er niets geschreven. Alleen wat vertrekt is een reden om te schrijven, nooit een geweigerde of uit de wachtrij gehaalde operatie. Wordt er aan het eind geschreven, dan gaat wat nog wacht mee als dat past, zoals bij een gewone wijziging; anders alleen wat vertrekt. Waar geen kopie is (nooit bewaard, gewist) komt er geen. Past het niet, dan blijft de oude kopie staan en gaat het versturen door.
- **Eén verzender per gebruiker over tabbladen heen.** Tabbladen en de PWA naast een browsertab delen de outbox in localStorage. `runFlush` verstuurt daarom alleen met het slot `lijstjes-flush-<userId>` (`withFlushLock` in `lib/flushLock.ts`): Web Locks (`navigator.locks`) waar die bestaat, anders een lease in localStorage (`lijstjes:flush-lease:<userId>`, 15 s geldig, tijdens het versturen verlengd). Een tweede tabblad wacht op het slot (hooguit 30 s, `LOCK_WAIT_MS`; daarna verstuurt het zonder slot) en leest de wachtrij daarna opnieuw, dus een al verstuurde operatie gaat niet nog eens. Kan geen van beide (geen opslag, weigering), dan wordt zonder slot verstuurd zoals vroeger; creates zijn idempotent, dus dat blijft veilig. Het `storage`-event op de outbox- en sync-key ververst de wachtrijlengte, de pill en het sync-tijdstip in de andere tabbladen; daarvoor bewaart ook een geslaagde flush het tijdstip in de sync-meta.
  - **Bekende beperking: twee open tabbladen (LST-0102, LST-0117; bewuste keuze van de gebruiker, 2026-12-31: komt zelden voor).** Een tabblad volgt wat een ander tabblad wijzigt pas bij zijn volgende pull. Een wijziging vanaf een oud scherm kan die van het andere tabblad dus terugdraaien of verwijderen, bij taken en bij lijstjes. Hier wordt niets voor gebouwd.
- **Timeout breekt af, nooit twee requests tegelijk.** Elk request van de sync (ook de pull) krijgt een `AbortSignal` (`.abortSignal(signal)`); na `REQUEST_TIMEOUT_MS` (10 s) wordt het afgebroken en telt de poging als mislukt. Schrijfrequests van één client lopen na elkaar: een nieuw request (ook de retry) wacht tot het vorige echt gestopt is. Stopt dat ook niet binnen 10 s, dan mislukt de nieuwe poging als timeout zonder iets te versturen en probeert de backoff het later opnieuw. Dit is een extra beveiliging; de idempotente creates hierboven blijven het echte vangnet.
- **Een run hoort bij één keer inloggen (LST-0103/LST-0128).** Na uitloggen of een ander account (ook A, B en terug naar A) vertrekt er geen schrijfrequest meer uit de oude wachtrij, en het antwoord op wat al onderweg was telt niet: geen verstuurd, geen poging, geen fout, geen tijdstip. Alleen een create die (misschien) is aangekomen telt wel, anders voegt `compactOutbox` er een latere wijziging in en gaat die verloren: gelukt = verstuurd (zonder de eigen sessie vertrekt hij niet), geen antwoord = een mislukte poging. Blijft de wachtrij bewaard, dan gaat die wijziging bij de volgende login nog eens mee; de nieuwe run wacht dan op de oude van hetzelfde account. Reden: supabase-js leest de sessie pas als een request echt start; zonder sessie raakt een update niets en geeft de server toch geen fout. Vergelijk na een `await` in `useSync` daarom met `currentSignIn()`, nooit met het `userId`. Dezelfde gebruiker opnieuw (`TOKEN_REFRESHED`) is geen wissel. Eén uitzondering: de vier `*.reorder`-operaties tellen met hun terugval op één update per rij als één request; wisselt het account daarbinnen, dan gaan die updates nog weg.
- **Zonder eigen sessie vertrekt er niets naar de database (LST-0130).** `fetchWithSession` (`lib/supabase.ts`) houdt elk request tegen dat niet naar de inlogserver (`/auth/v1/`) gaat en geen eigen sessie meekreeg. Reden: lukt verversen even niet, dan verstuurt supabase-js het toch, met alleen de publieke sleutel en zonder `SIGNED_OUT`; een update of delete raakt dan niets, een pull komt leeg terug, en geen van beide geeft een fout. Het telt als een weggevallen verbinding: tijdelijk, een mislukte poging, nooit geparkeerd, niemand uitgelogd. Geef de client nooit een andere `fetch` zonder deze controle.
- **Een antwoord dat niet van de database komt, telt als een weggevallen verbinding (LST-0135, LST-0136).** supabase-js meldt als gelukt: een 404 zonder inhoud of met een lijst, een fout met alleen `null`, `0`, `false` of `""`, en elk succes, wat er ook in staat; een proxy of wifi-netwerk kan zo antwoorden. `fetchWithSession` geeft dan een fout: tijdelijk, nooit geparkeerd. Een wijziging die lukt is een lege 201 of 204. Bij elk ander succes op een wijziging, en bij een pull met een lege lijst zonder leesbaar totaal, vraagt hij de database eerst één keer om één rij als object. Komt die rij, of een 406 met een foutcode (er is geen rij), dan geldt het antwoord. Een fout met een object (ontbrekende tabel of functie, geen toegang) blijft gewoon een weigering. Telt nog wel als verstuurd: een lege 201 of 204 van een proxy, en een ander onecht succes als lezen wel lukt (zie `docs/bugs/LST-0136-false-proxy-answers/BUG.md`).
- **Item toevoegen herschikt de lijst niet.** Het nieuwe item komt bovenaan met positie `bovenste positie − 1` (negatief mag; server en pull sorteren op `position`), dus alleen een `item.create` en geen `item.reorder`. Slepen nummert de lijst wel opnieuw door.
- **Volgorde opslaan in één request:** `item.reorder` en `list.reorder` roepen de databasefuncties `reorder_items` / `reorder_lists` aan (`supabase/reorder.sql`, `security invoker`: de RLS-regels gelden onverkort). Eén statement, dus alles of niets — een verbroken verbinding laat geen half opgeslagen volgorde meer achter. Bestaan de functies (nog) niet (`PGRST202`/`42883`), dan valt de app terug op één update per item en onthoudt dat per client en per script (`reorder.sql` voor items/lijsten, `tasks.sql` voor `reorder_tasks`). Een échte fout van de functie valt **niet** terug, maar wordt gemarkeerd en opnieuw geprobeerd.

### 7.4 Sync-indicator (vereist)

De **sync-interface** (`SyncIndicator.vue`) staat **rechts in de kop van de pagina** en is bewust **compact**: een kleine pill, geen blok (tekst `text-xs`, 12px: de status- en tijdtekst zijn in LST-0031 van 8/7px naar 12px gegaan, besluit van de eigenaar). Zij staat in zowel het **overzicht** (`HomeView.vue`, rechts in de rij van de oranje streep (`UiAccentLine`) en de sectieknop, die **onder** de titel staat; vóór LST-0041 stond daar het kopje `OVERZICHT`) als de **detailweergave** (`ListDetailView.vue`, rechts in de rij van de terugknop 'Alle lijstjes', die **onder** de titel staat). Op beide schermen staat de pill bewust **niet** naast de titel: de titelrij bevat alleen de titel (en op het overzicht de accountknop), zodat een uitklappende pill de titel nooit smaller maakt of het einde ervan afdekt (#46, #50).

- **Bezig (`syncing`) → alleen een spinner.** Geen tekst, geen kleur, geen tijd. De pill is dan niet klikbaar.
- **Idle (`synced`) → groen**: groene dot + `Gesynchroniseerd`, met het tijdstip van de laatste succesvolle sync er naast.
- **Wachtrij (`pending`) → geel/amber**: dot + `In wachtrij` (outbox niet leeg, nog niet verzonden). Door de wachttijd van §7.3 staat de pill na elke wijziging tot 30 s op `In wachtrij`; de gebruiker kan zelf eerder synchroniseren met de pill of de swipe. Dit is ook de **bedoelde** stand als taakoperaties wachten op een nog niet uitgevoerde `supabase/tasks.sql` (deploy-gat, §7.3): amber, nooit rood, en uitloggen wapent `Toch uitloggen` omdat ze nog niet verstuurd zijn.
- **Fout (`error`) → rood**: rode dot + `Fout bij synchroniseren`. Ook zolang er geparkeerde operaties zijn (§7.3). **Er staat geen tekst onder de pill** — de foutmelding wordt niet in de UI getoond (bewuste keuze van de gebruiker); de status is alleen zichtbaar via de pill zelf. Geparkeerde wijzigingen staan in het venster achter de pill (LST-0070, hieronder), ook daar zonder code of fout.
- **Inklappen:** na 1,5 seconden stabiele status verdwijnt het tekstlabel en blijft alleen de dot over. Dat geldt **zowel voor `synced` als voor `error`** — dezelfde `COLLAPSE_AFTER_MS`-timer en hetzelfde `data-collapsed="true"` (de utilities `group-data-[collapsed=true]:`), dus één implementatie voor beide statussen. Bij `error` blijft de rode dot staan.
- **Tijdstip** (LST-0061, LST-0068, LST-0076): het tijdstip staat naast de pill in de vorm van de taken (`formatTime`/`formatDateTime` in `lib/taskFormat.ts`): `14:05` als de sync van vandaag is, anders `07/12/2026, 09:30`, zonder seconden. Is het een datum bij `synced`, dan laat de pill het woord `Gesynchroniseerd` weg (alleen dot en datum), zodat hij op 360px naast `Mijn taken >` past; `In wachtrij` en `Fout bij synchroniseren` staan er met hun woorden: bij `error` staat er nooit een tijdstip, bij `pending` alleen als de laatste sync vandaag was (`In wachtrij 14:05`), anders alleen `In wachtrij` (ook als er nog nooit gesynchroniseerd is). Zo blijft de pill bij een fout of wachtrij op 360px in elke rij; de terugknoppen ernaast breken nooit af (`whitespace-nowrap`). Tooltip en `aria-label` houden het woord en altijd de volledige datum (`07/12/2026, 14:05`). De tooltip bestaat uit zinnen: `In wachtrij. Laatste sync: 07/12/2026, 14:05. 2 in de wachtrij.` (het laatste deel alleen met een wachtrij, LST-0094). Cijfers van gelijke breedte (`tabular-nums`) heeft DM Sans in de app niet: die klasse doet niets (LST-0083).
- **Te weinig ruimte** (LST-0115, LST-0124): met een grote letter (minimale lettergrootte in de browser, lettergrootte van Android), een smal scherm of een lange sectienaam toont de pill **minder**, in plaats van tekst af te knippen of over de knop ernaast te vallen. Vandaag gesynchroniseerd: alleen de tijd. Een oudere datum: alleen de datum. `In wachtrij`: zonder tijd. Nog nooit gesynchroniseerd: alleen `Gesynchroniseerd`. Past ook dat niet, dan blijft alleen de dot over, gelijk aan de ingeklapte pill. Wat niet past verdwijnt alleen uit beeld (`sr-only` of 0px breed, nooit `hidden` of `invisible`): de schermlezer leest een nieuwe stand dan nog voor. Het tijdstip is `relative`, anders maakt de verborgen klok de pagina breder dan het scherm. `Fout bij synchroniseren` houdt zijn woorden en eindigt op `…`. Tooltip en `aria-label` houden altijd alles.
  - De keuze is alleen CSS, niets wordt in code gemeten: de wortel van de pill is een container die de vrije ruimte in de rij vult, en elke vorm (`data-form`) heeft een grens als token (`--container-pill-*`, gebruikt als `@max-pill-*:`). De rij geeft de pill dus altijd alle ruimte (`min-w-0 flex-1`).
  - De grenzen staan in `ch`, de breedte van de `0` van de letter die er echt staat, gemeten met DM Sans. Andere tekst in de pill of een ander lettertype: meet opnieuw; `tokens.spec.ts` bewaakt de getallen. Ook `--spacing-sync-time`, `--spacing-sync-label` en `--spacing-sync-pill` staan in `ch` en groeien zo mee.
- **Actie:** de pill zelf is de knop — `Synchroniseer nu`, of `Probeer opnieuw` wanneer er een fout is (retry van failed operations). Is er een geparkeerde wijziging, dan heet de actie `Bekijk niet verstuurde wijzigingen` en opent een klik het venster hieronder (`aria-haspopup="dialog"`); tekst en uiterlijk van de pill blijven gelijk. Anders doet een klik een **volledige sync** (`syncWithServer`: outbox pushen en daarna de server binnenhalen), ook als de pill is ingeklapt tot alleen de dot. De klikzone is minimaal 44×44 px (`--spacing-touch-grow`, LST-0125: krimpt niet mee met een kleine tekstgrootte in de browser, groeit wel mee met een grote) via een transparante rand van 13px met een even grote negatieve marge (`--spacing-touch-edge`, ook voor het bewerkveld van een item, LST-0140); de pill oogt daardoor niet groter. In het overzicht ligt de accountknop over de bovenkant van die rand: een tweede, onzichtbaar klikvlak iets lager houdt de pill daar 44px hoog, ingeklapt (LST-0140) en uitgeklapt (LST-0145). Dat vlak zakt met een kleine lettergrootte nooit minder dan 4,5px (`--spacing-touch-drop`), en onder de kop van de overzichten blijft altijd minstens 26px vrij (`--spacing-header-gap`), zodat het de eerste kaart niet raakt (LST-0149). De `aria-label` bevat status, actie en het laatste sync-tijdstip.
- **Venster `Niet verstuurd` (`ParkedChangesDialog.vue`, LST-0070):** één regel per geparkeerde wijziging van lijsten en taken, met de naam en eronder wat er gebeurde en waar (`Item toegevoegd aan Boodschappen`, `Taak gewijzigd in Klussen`; teksten in `lib/parkedChanges.ts`). Een verwijdering bewaart geen naam en heet `Een item`, `Een taak`, `Een lijstje` of `Een takenlijst`. Per regel `Weggooien` met twee tikken (§8.6); bij een geweigerd nieuw lijstje staat er na de eerste tik `Gooit ook alles in dit lijstje weg.` (takenlijst: `Gooit ook alles in deze takenlijst weg.`), en gaan er latere wijzigingen van hetzelfde mee (`discardsLater`) `Gooit ook latere wijzigingen hiervan weg.`; nooit twee regels, in de stijl van de regel in §8.3, zolang de knop gewapend is. Onderaan `Probeer opnieuw` (volledige sync). Het venster sluit vanzelf als er niets meer geparkeerd is. Na het weggooien gaat de focus naar de knop van de volgende regel, na het sluiten terug naar de pill. Het venster staat in `App.vue` (`useParkedDialog`), niet in de pill: het blijft open als de pagina erachter verdwijnt, en de focus gaat dan naar de pill van de pagina die er wel is.
- **De spinner staat er precies zolang er iets loopt (LST-0121).** `refreshStatus()` in `useSync` leidt de stand af, in deze volgorde: offline (rood), een lopende verzending of volledige sync van dít account (`syncing`), een fout (rood), een wachtrij (amber), en anders groen. Elke uitgang van `doFlush` en `syncWithServer` leidt opnieuw af nadat het lopen is afgemeld. De stille inhaalpull telt niet als lopend, en een gewone verzending die nog op het slot van een ander tabblad wacht (§7.3) ook niet: die staat op `In wachtrij`.
- **Eén sync-functie.** Alles wat de gebruiker als synchroniseren ziet — de pill, `Probeer opnieuw` en `Weggooien` in het venster, terugkeren naar de app/het tabblad (`visibilitychange` in `App.vue`), het opstarten (`hydrate`) en de swipe omlaag (§8.14) — loopt via `syncWithServer()` in `useSync`. Er draait er hooguit één tegelijk per keer inloggen: een ander account wacht niet op de sync van het vorige en begint meteen zelf (LST-0103); de pill staat de hele tijd op `syncing` en eindigt op `synced` of `error`. Een mislukte pull maakt de pill rood tot alles alsnog binnen is: bij de volgende sync, of door de inhaalpull na de volgende verzending (LST-0104). De pull zelf staat in `useLists` (en voor de taakwachtrij in `useTasks` en `useTodoLists`, LST-0039/0050) en wordt met `registerPuller(fn, "lists" | "tasks")` aangemeld (geen circulaire import). Een wachtrij kan meerdere pulls hebben; ze lopen in volgorde van aanmelden (taken, dan takenlijsten), elk met zijn eigen bewaking van de wachtrij (`pinnedKeys`: niets meer te versturen, LST-0059). `useTasks` en `useTodoLists` volgen de gebruiker via `onSyncUserChange` van `useSync`; `App.vue` hoeft er niets voor aan te roepen. Pushen na een mutatie (na de wachttijd van §7.3), retry/backoff en het `online`-event flushen alleen de outbox (`runFlush`), op een nog open pull na (de stille inhaalpull hieronder, LST-0080).
- **Taken: begrensde pull (LST-0039).** De taak-pull haalt alle open taken plus de afgeronde met `completed_on` in de laatste 90 dagen (`TASK_WINDOW_DAYS`, gerekend vanaf de lokale datum van het apparaat). Een oudere dag laadt `useTasks().loadTasksForDay(datum)` alleen online, in `olderDays`: niet opgeslagen en buiten de pull, zodat de pull hem nooit kwijtraakt. Ook daar gaat het antwoord niet over lokale wijzigingen heen: de wachtende operaties gaan over het antwoord (`replayTasks`, §7.3), dus ook na opnieuw starten staat de wachtende stand op zijn dag (LST-0098). Is er tijdens het laden in dit tabblad iets gewijzigd, of iets verstuurd dat al wachtte, dan kan het antwoord van ervoor of van erna zijn: het telt niet en de dag wordt opnieuw gevraagd, hooguit drie keer (`DAY_LOAD_TRIES`) en alleen zolang die dag getoond wordt; daarna blijft de dag zoals hij was, met de gewone foutmelding (LST-0107). Wacht er van dezelfde taak nog een latere operatie, dan telt het antwoord wel: die gaat eroverheen. Een operatie die blijft wachten of geparkeerd is, kost geen extra request; alleen samengevoegde volgordes, wijzigingen van een takenlijst en een nooit verstuurde taak die weer verwijderd is, kunnen er een kosten. Uitvinken van zo'n oude taak zet hem in de cache (open taken staan altijd op het apparaat).
- **De pull gaat nooit over lokale wijzigingen heen.** `pullFromServer` vervangt de lokale state alleen als de outbox niets meer kan versturen (leeg, of alleen geparkeerde operaties en wat erachter wacht: dan rond hun sleutels, §7.3), **vóór én na** het request, en er tijdens de pull lokaal niets is gewijzigd (ook niet als die wijziging intussen al verstuurd is: het antwoord kan van vóór de insert zijn). Anders wordt het antwoord weggegooid en blijft de lokale state staan.
- **Een weggegooide pull is geen sync (LST-0080).** De pull geeft dan `PULL_DROPPED` terug (`types/sync.ts`): geen fout, maar ook niets binnen. Zolang er zo'n pull open staat komt er geen nieuw tijdstip, ook niet als er wel iets verstuurd is. `useSync` onthoudt per wachtrij dat de pull nog **open** staat en haalt hem in met een **stille inhaalpull** direct na de volgende verzending (dezelfde 30 s / 2 min van §7.3); is er niets te versturen (leeg, of alleen geparkeerd), dan na 30 s, zonder flush. Stil: geen spinner, en hij telt niet als wachtende wijziging. Hooguit één keer per verzending (wordt er tijdens een inhaalpull verstuurd, dan volgt die ronde er meteen op), dus nooit een eigen lus als iemand doortypt. Mislukt het versturen of is het apparaat offline, dan blijft hij open tot de bestaande retry of het `online`-event slaagt. Zodra alles binnen is (ook door de pill, de swipe of terugkeren) vervalt hij, net als bij uitloggen of een ander account. Een echte fout in de inhaalpull maakt de pill rood zoals elke pull-fout en laat hem open voor de volgende verzending; viel tijdens de inhaalpull de verbinding weg, dan is het geen pull-fout. Een nieuwe pull die zijn antwoord weggooit geeft altijd `PULL_DROPPED`, nooit `null`.
- **Geen nieuw tijdstip zonder gegevens (LST-0104, LST-0105).** Ook een pull die mislukt, of die een volledige sync overslaat omdat het versturen mislukte of het apparaat offline is, blijft open en gaat mee met dezelfde stille inhaalpull (na de retry, `online` of de volgende verzending). Tot alles binnen is blijft het tijdstip van de laatste volledig gelukte sync staan, op het scherm en in de opslag (per tabblad: verstuurt een ander tabblad zonder open pull, dan schrijft dat wel een nieuw tijdstip). Een mislukte pull plant zelf niets, en houdt de pill rood tot hij binnen is, ook als een latere volledige sync niet kan versturen. Niet open blijven: de taken-pull zonder `tasks`-tabel (deploy-gat) en alles nadat de opslag elders is gewist.
- **Eén plek schrijft het tijdstip (LST-0120).** Alleen `markSynced` in `useSync` schrijft `lastSyncedAt` in `lijstjes:sync:<userId>`, en pas als lijsten én taken zonder fout verstuurd zijn en er geen pull open staat. Wat je tijdens een gewone verzending nog wijzigt, telt daarvoor niet mee: dat gaat met de volgende mee. `flushOutbox` kent maar één wachtrij: bij de lijsten bewaart hij alleen `lastError` en laat hij het tijdstip staan. Gaan de lijsten goed en de taken niet (fout, geparkeerd, geen `tasks`-tabel), dan houden het scherm en de opslag dus het oude tijdstip, ook na opnieuw openen. `lijstjes:task-sync:<userId>` is alleen voor diagnose en houdt zijn eigen tijdstip.
- **Een pull is compleet of een fout (LST-0078).** De server kapt een select stil af op zijn rijlimiet (PostgREST `db-max-rows`), ook de geneste items per lijst. Elke pull gaat daarom door `selectAll` (`lib/sync.ts`): hij vraagt het totaal mee (`count: "exact"`) en haalt zo nodig de volgende pagina op `id` (`id` groter dan het laatst ontvangen; geen offset, dus schuivende rijen komen niet dubbel en raken niet kwijt). Onder de limiet blijft het één request. Zonder bruikbaar totaal bladert hij tot een lege pagina. Elke fout op een latere pagina en een pagina die niet verder brengt maken de hele pull een fout zonder data. De weergavevolgorde (`position`, dan datum) maakt het apparaat. De items komen genest op `id` mee, met per lijst ook het hoogste item-id (`last_item`); ontbreekt dat in de ontvangen items, dan haalt de pull de rest van die lijst apart op. Een antwoord zonder fout dat geen lijst is, maakt de pull ook een fout (LST-0135); een lege lijst is gewoon leeg. Leg de limiet nergens als getal vast. Nieuwe selects van meer dan één rij gaan ook via `selectAll`.
- **Geen "Verversen"-knop** meer (noch in het accountmenu, noch in de detailheader). De cloud wordt ingehaald bij inloggen/hydrateren, wanneer de gebruiker terugkomt op het tabblad en via de pill. De automatische pull bij terugkeren gebeurt **hooguit één keer per 30 s** (`syncWithServerIfStale`, gerekend vanaf de vorige volledige sync); de pill en de swipe zijn niet begrensd.

### 7.5 Foutmeldingen (nooit ruwe fouten tonen)

- **Een `TypeError` of andere technische fout mag nooit zichtbaar zijn voor de gebruiker.**
- **Fouten worden afgehandeld én gemapt:** `src/lib/errorMessages.ts` bevat `toUserFacingError(error: unknown): string`. Bekende gevallen krijgen leesbare NL-tekst (netwerk/timeout, geen toegang door RLS of `42501`: `Geen toegang tot deze gegevens.`, duplicaat, een waarde die de server weigert (`22P02`): `De server kon deze wijziging niet verwerken.`), en **alles onbekends valt terug op `Synchronisatie mislukt. Probeer het opnieuw.`**. Nooit `err.message` van een onbekend type direct tonen. Codes en korte woorden (`42501`, `22P02`, `rls`) matchen alleen als heel woord, nooit als deel van een ander woord of getal (LST-0058).
- `flushOutbox` mag **nooit rejecten**: gewone fouten worden omgezet naar `{ ok: false, error: <NL-tekst> }`, en `lastError` is altijd een **string**.
- `doFlush` in `useSync.ts` staat in `try/catch/finally`, zodat `flushing` altijd vrijkomt, de status nooit blijft hangen op `syncing`, en de retry/backoff blijft werken.
- Details mogen naar `console.warn` **achter `import.meta.env.DEV`**, nooit naar de UI en nooit als `console.log` in productiecode.
- Hetzelfde principe geldt voor auth: de fout "email not confirmed" wordt vertaald naar `Je e-mailadres is nog niet bevestigd. Vraag een nieuwe verificatielink aan of klik op de link in je mail.`, en een rate limit naar een vriendelijke NL-tekst zonder technische termen.
- **Volle opslag (LST-0071):** een schrijfactie die `localStorage` weigert omdat hij vol is, wordt in `src/lib/storage.ts` één fout: `StorageFullError`. Alleen die fout wordt opgevangen (`storageWasFull`); elke andere fout komt ongewijzigd naar buiten. De tekst is altijd `Opslag op dit apparaat is vol. Je wijziging is niet bewaard.` (`STORAGE_FULL`), op één van twee plekken, voor één wijziging nooit op allebei:
  - **Getypt in een veld** (toevoegen, hernoemen, taakdetails): de rode regel onder dat veld (`UiFieldError`, `role="alert"`, `aria-invalid`). De taakdetails bewaren alle velden in één keer: daar staat één regel voor de hele dialoog, zonder `aria-invalid` op een veld. De getypte tekst blijft staan; de regel verdwijnt zodra je verder typt. Een geweigerde titel probeert het veld bij Enter opnieuw, en bij blur zodra de regel door verder typen weg is, ook als de tekst weer dezelfde is (de browser vuurt dan geen `change`). Sluit de pagina of de bewerking van een hernoemveld terwijl de regel er staat, dan neemt de rode balk het over. Annuleren (Esc, een dialoog sluiten) meldt niets.
  - **Zonder veld** (afvinken, verwijderen, slepen): 5 seconden de rode balk (`UiBanner`, `useStorageNotice`). `App.vue` vangt de fout met `onErrorCaptured`; een listener buiten Vue (`useDragMove`) en een dialoog die dicht moet, vangen hem zelf. De verwijderdialoog sluit alleen bij deze fout.
  - **Alleen de wachtrij telt:** is de operatie bewaard maar past de lokale kopie of de laatst bezochte pagina niet meer, dan volgt geen melding: de wijziging staat op het scherm, wordt verstuurd en staat er na opnieuw starten nog zolang ze in de wachtrij staat (§7.3, LST-0089); bij het versturen komt ze alsnog in de kopie als die dan past (§7.3, LST-0096).
  - **Bekende grens (LST-0119):** zolang de volledige stand niet past, tellen weigeringen niet mee en wordt de foutcode niet bewaard. Een wijziging die de server blijft weigeren, wordt dan niet geparkeerd, en haar bundel gaat steeds als geheel opnieuw. Wat erachter staat én de rest van die bundel wachten, tot er weer plek is.

### 7.6 Open registratie met e-mailverificatie

Er is **open registratie**, maar een account is pas bruikbaar **nadat het e-mailadres is bevestigd**. De bevestiging is verplicht en wordt in de **database** afgedwongen.

- **Aanmelden:** `RegisterView.vue` stuurt `supabase.auth.signUp({ email, password, options: { emailRedirectTo } })`. De gebruiker kiest zelf een e-mailadres en wachtwoord (minimaal **6 tekens**); er is geen token of uitnodiging meer.
- **Bevestigingsmail:** Supabase verstuurt de "Confirm signup"-mail met `{{ .ConfirmationURL }}`. Na signup is er **geen sessie**: de app toont `VerifyEmailView.vue` met `Er is een e-mail verzonden naar <email>. Klik op de link in de mail om je account te accepteren.` en een link om een **nieuwe** verificatielink op te vragen (`resendVerification`).
- **Afdwinging gebeurt in de database**, niet in de app: de Supabase-instelling **"Confirm email" staat AAN** (inloggen zonder bevestiging wordt server-side geweigerd) én de RLS-policies van `lists`/`list_items` eisen `public.is_email_confirmed()` (in `supabase/verification.sql`). Een sessie zonder bevestiging kan dus niets lezen of schrijven.
- **Bevestigingslink:** `emailRedirectTo` is native `com.lijstjes.app://` en op het web de volledige pagina-URL (`origin` **plus** `pathname`), zodat het ook onder een subpad zoals de GitHub Pages-projectpagina `/Lijsten/` klopt (zie §10.3). De link logt de gebruiker **automatisch in**; de app toont daarna een kleine **groene bevestiging**.
- **Verificatietokens** (in de URL-hash) worden niet gelogd, niet in `localStorage` bewaard en niet in de UI of in foutmeldingen getoond; ze worden meteen uit de URL gehaald (`history.replaceState`).
- **Het uitnodigingssysteem is volledig verwijderd:** geen `invites`/`invite_claims`, geen `claim_invite`, geen `enforce_invite_on_signup`-trigger en geen `com.lijstjes.app://invite` deep link. De oude `supabase-invites.sql` is vervangen door `supabase/verification.sql`.
- **Geen eigen SMTP-provider.** Bewust besluit: de bevestigings- en herstelmail gaan via de standaardaflevering van Supabase, met een harde limiet van enkele mails per uur en een kans op spam. De mail kan dus uitblijven. De UI meldt dit zonder technische termen als "rate limit" of "SMTP"; de resend-knop heeft een **cooldown van 60 seconden**.
- **Registratie staat bewust UIT** (besluit gebruiker, 2026-11-02): "Allow new users to sign up" is uitgeschakeld, zodat er voorlopig geen nieuwe accounts bij komen. De registratiecode blijft staan; een poging geeft `Nieuwe accounts aanmaken is op dit moment niet mogelijk.` (`SIGNUP_DISABLED`). Zet de instelling **niet** zelf aan; dat is een keuze van de gebruiker.
- **Supabase-instellingen** (nodig voor het functioneren): Email-provider aan, "Allow new users to sign up" **uit** (zie hierboven; aan zodra registratie weer open moet), "Confirm email" **aan**. Site URL en Redirect URLs staan op **`com.lijstjes.app://`** — het app-schema, **geen** webadres: de app draait als Android-app zonder webhost. Voor webtesten staat `http://localhost:5173` er ook bij. De volledige checklist staat in `supabase/verification.sql`.

## 8. Functiespecificaties

### 8.1 Voorbeeldlijsten

De oude voorbeeldlijsten (`"Weekend plannen"`, `"Boodschappen"`) zijn **volledig verwijderd**. Nieuwe accounts starten **leeg**. Er wordt **geen** automatische seeding gedaan voor ingelogde gebruikers.

### 8.2 Verwijder lijst — knop verplaatst

- De **'verwijder lijst' knop** staat **in het lijstoverzicht (home)**, niet in de detailweergave.
- **Per lijst** verschijnt er een **verwijderknop** op elke lijstkaart in het overzicht (`ListsOverview.vue`).
- **Navigatie:** klikken op de lijstkaart opent de lijst (detail). Klikken op de verwijderknop **mag geen navigatie triggeren** (stop event propagation).
- De oude verwijderknop in de detailheader (`#delete-list-button`) is **verwijderd**.

### 8.3 Bevestigingspopup voor het verwijderen van een lijst

Bij klikken op "verwijder lijst" (per kaart) opent een **bevestigingsmodal/dialog** (`ConfirmDeleteDialog.vue`).

**Exacte teksten:**

- Titel/hoofdtekst: **`Voer lijsttitel in om de lijst te verwijderen`** (exact deze zin)
- Label invoerveld: duidelijk, bv. "Lijsttitel"
- Knoppen: "Annuleren" / "Verwijderen"

**Vereisten:**

- Modal is `aria-modal="true"`, focus wordt gevangen, ESC sluit zonder actie, klikken buiten sluit zonder actie (cancel).
- Invoerveld krijgt focus bij openen.
- Validatie: gebruiker moet de **exacte titel** van de lijst invoeren. Vergelijking is **exact en hoofdlettergevoelig**, na `trim()`.
- Bij **succesvolle validatie** wordt de lijst verwijderd. Bij **foutieve invoer** wordt **geen** lijst verwijderd, en er verschijnt een **inline foutmelding** (bv. "Titel komt niet overeen").
- De lijst wordt pas verwijderd na succesvolle validatie (client + outbox → sync). Geen `window.confirm` meer.
- **Takenlijsten** (LST-0051) gebruiken dezelfde dialoog met `kind="todoList"`: `TAKENLIJST VERWIJDEREN`, `Voer de naam in om de takenlijst te verwijderen`, label `Naam van de takenlijst`, fout `Naam komt niet overeen`, en daarboven `Verwijdert ook N open taken.` (`1 open taak`; alleen bij N > 0, `aria-describedby` op het veld). Zijn de taken nog nooit opgehaald (`tasksKnown`, §8.18), dan staat op diezelfde plek `Verwijdert ook alle taken in deze lijst.`, zonder getal (LST-0110). De takenlijst gaat met al zijn taken weg (`deleteTodoList`).

### 8.4 Taken: `[ ]` / `[x]` prefix

- Taken krijgen `[ ]` voor de titel om ze tijdens het project af te kunnen kruisen `[x]`.
- Dit geldt **uitsluitend** voor `docs/tasks.md` en de planbestanden. Het is **geen** app-feature: de prefix wordt **niet** in de database of item-tekst opgeslagen.
- Een taak wordt **pas** op `[x]` gezet **ná succesvolle voltooiing** (aantoonbaar getest, build/typecheck ok, en functionaliteit werkt). Niet eerder.

### 8.5 Item afvinken

- Wanneer een item als `done = true` wordt opgeslagen, wordt het visueel weergegeven als afgerond (doorgestreept en grijs, via `data-done` op de rij).
- De app zelf slaat **geen** `[x]` prefix op in de `text` — de UI rendert alleen de visuele status.
- De checkboxes op de detailpagina zijn **vierkant met afgeronde hoeken**, in dezelfde radius-stijl als de andere knoppen in de app (dus **niet** `rounded-full`). Dat is `UiCheck` met `rounded-sm`; de toestand staat in `data-checked`, de rij in `data-done`.

### 8.6 Items verwijderen via dubbele input

Het verwijderen van een item in de detailweergave — en het **'Verwijder afgevinkt'**-knop — gebeurt via **twee klikken**, zonder dialog:

1. **Eerste klik:** de knop wordt **geactiveerd** (armed): achtergrond wordt de oranje kleur, icoon/tekst wit, en de knop krijgt `aria-pressed="true"` met een aangepast `aria-label` (`Bevestigen: …`).
2. **Tweede klik:** pas dan wordt verwijderd.

Regels:

- **Er is altijd maar één knop armed tegelijk.** Het armen van een andere knop herstelt de vorige onmiddellijk.
- **Auto-herstel na 5 seconden** (`ARM_TIMEOUT_MS`) zonder tweede klik: de knop valt terug naar de normale stijl en het woord 'verwijderen' verdwijnt uit de `aria-label` weer.
- Ook herstel bij: ESC, wisselen van lijst (`activeListId`), en wanneer het item uit de lijst verdwijnt. Bij het wisselen van tabblad (`visibilitychange`) eveneens.
- De armed-status moet **zonder hover** zichtbaar zijn (touch schermen kennen geen hover): de verwijderknop op een item mag niet alleen op hover verschijnen.
- De 'Verwijder afgevinkt'-knop blijft **uitgeschakeld** als er niets afgevinkt is.
- De logica zit in één generieke composable: `useArmedConfirm.ts`.
- **Geen** `window.confirm` en **geen** dialog voor deze acties — het gevraagde gedrag is expliciet de twee-staps knop.
- **Een item leegmaken verwijdert het niet (LST-0060).** Wordt de tekst bij het bewerken leeg bevestigd (blur of Enter), dan blijft de oude tekst staan, zoals bij een lijsttitel. Verwijderen doet alleen de prullenbak met de twee-staps knop. De Android-terugknop op een lijstpagina heft eerst een gewapende knop op (§8.13), pas daarna gaat hij naar het overzicht.

### 8.7 Laadscherm (`SplashView.vue`)

- Bij het **opstarten van de applicatie** is altijd eerst het laadscherm zichtbaar, ook als de sessie meteen bekend is.
- **Authentieatie vindt op de achtergrond plaats.** Het laadscherm wacht tot de sessie bekend is; is er een sessie, dan wordt daarna het overzicht getoond, anders de inlogpagina. Een sessie op dit apparaat telt meteen, ook als ze verlopen is (LST-0132, §7.1).
- Het laadscherm toont de **apptitel `Lijstjes`** in dezelfde stijl als op de overzichtspagina, met een **oranje horizontale streep eronder**, identiek aan de titelstreep op de detailpagina.
- **Rechtsonderin de pagina** staat een **spinner** zolang het laden duurt (`UiSpinner`, animatie `animate-spin-fast`).
- Het laadscherm **kan niet scrollen**: `fixed inset-0 h-dvh overflow-hidden bg-paper`.
- Toegankelijkheid: `role="status"`, `aria-busy="true"`, en een visueel verborgen tekst (`Laden…`, `sr-only`) zodat de status voorgelezen wordt.
- Het overzicht mag niet eerst leeg flitsen: toon het laadscherm ook tijdens de eerste `hydrate()` van een ingelogde gebruiker, met een **maximumwachttijd van 3 seconden** als vangnet. De timers (400 ms minimum, 3 s vangnet) staan in `useSplash.ts`; `App.vue` start ze in `onMounted` en ruimt ze op in `onBeforeUnmount`.

### 8.8 Accountmenu

Het accountmenu (`AccountMenu.vue`) heeft deze **volgorde**, exact:

1. `Weergave` met de keuze `Licht` / `Donker` / `Systeem` (§8.20, LST-0053)
2. `Wat is er nieuw` (§8.21, LST-0082), in de stijl van `Uitloggen`; ontbreekt zolang geen enkele release regels heeft
3. `Account`
4. `<email>` van de ingelogde gebruiker
5. `Uitloggen`

`+ Nieuw lijstje` en `+ Nieuwe takenlijst` staan **niet meer in het menu** (LST-0052): ze staan onder de laatste kaart van het eigen overzicht (`OverviewCreateLink`, `data-testid="new-list"`, 44 px hoog) en openen dezelfde dialoog als voorheen (`NIEUWE TAKENLIJST` / `Hoe heet de takenlijst?`, LST-0051). Zonder kaarten is de knop van de lege staat (`OverviewEmpty`) de koppeling; er komt dan geen tweede bij.

- De **accountknop wordt oranje** zodra het menu open is, en wordt **hersteld** naar de normale stijl zodra het menu weer sluit (de stijl hangt aan `aria-expanded="true"`, `UiIconButton`).
- **In de Android-app wordt de knop niet blauw bij tikken.** Onderdruk de standaard tap-highlight van het platform: `-webkit-tap-highlight-color: transparent` (en `touch-action: manipulation`) voor knoppen. Dat staat voor alle knoppen in de base-laag van `src/styles/main.css`. De focusring blijft zichtbaar via de globale `:focus-visible` daar — dus nooit `outline-none` zonder alternatief.
- Toegankelijkheid: `aria-expanded` en `aria-controls` op de knop, ESC sluit het menu, focus gaat terug naar de knop, klikken buiten sluit (bestaande `onDocumentClick`).

### 8.9 Inlogpagina

- De inlogpagina (`LoginView.vue`) heeft het inlogformulier: e-mail, wachtwoord, `Inloggen` en `Wachtwoord vergeten?`.
- Daarnaast een **`Registreren`-knop** die naar de registratiepagina gaat (`RegisterView.vue`).
- Na een geslaagde **e-mailbevestiging** toont de app een kleine **groene** bevestiging (`App.vue`, globaal, `role="status"`), bijv. `Je account is bevestigd.`; die verdwijnt na ~5 s vanzelf. De banner verschijnt ook op de inlogpagina wanneer er geen sessie is (fallback).

- **Een e-maillink die niet werkte** (LST-0049): de inlogpagina toont bovenaan een melding (`data-testid="auth-link-message"`, `role="alert"`, `data-state="link-expired"`, `data-link="recovery|signup|unknown"`) met de vaste tekst `LINK_EXPIRED` (`Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.`); bij een herstellink staat eronder de tekstknop `Nieuwe herstellink aanvragen` (`data-testid="auth-link-retry"`, zelfde actie als `Wachtwoord vergeten?`). Bij een verbindingsfout (`data-state="link-network"`) staat er `NETWORK_ERROR` en geen knop: de link kan nog geldig zijn. Nooit de ruwe Supabase-fout (§7.5). De melding hoort bij `deepLinkProblem` in `useAuth`: gewist bij inloggen, bij een nieuwe aanvraag, bij een geslaagde link en bij uitloggen, en niet gezet zolang er een gebruiker is ingelogd. Zie §8.11.

### 8.10 Overzichtspagina — titel

- De titel `Mijn lijstjes` (op Taken: `Mijn taken`, LST-0041) mag niet worden afgeknapt: de **onderkant van de 'j' moet zichtbaar blijven**. Een regelhoogte van 1 snijt de descender weg, dus `h1` heeft in de base-laag van `main.css` `line-height: 1.12` en de titel in `HomeView.vue` een `pb-[9px]`.
- Past de titel niet naast de accountknop, zoals met een grote letter op Android, dan gaat hij naar een tweede regel (`Mijn` / `lijstjes`), even groot en nooit met `…` (LST-0148).
- Geldt ook op mobiele schermen (de breakpoint verkleint de `font-size`, maar de regel blijft).

### 8.11 Deep link en wachtwoord herstellen

De app draait als **Android-app zonder webhost**. Er is dus geen webadres; de **e-mailbevestiging** en het **wachtwoordherstel** komen binnen via een deep link met eigen scheme.

- **Scheme:** `com.lijstjes.app`, vastgelegd in `android/app/src/main/res/values/strings.xml` als `custom_url_scheme`. Wijzig dit niet zonder de `AndroidManifest.xml` en de Supabase Site URL mee te wijzigen.
- **Intent-filter:** in `AndroidManifest.xml` een **tweede** `<intent-filter>` in de `<activity>`, met `VIEW` / `DEFAULT` / `BROWSABLE` en `<data android:scheme="@string/custom_url_scheme" />`. **Zonder `android:autoVerify="true"`** — dat geldt alleen voor App Links op een gedomein dat je bezit, en het zou de custom scheme laten falen.
- **Ontvangen:** bij het opstarten `App.getLaunchUrl()` én tijdens het draaien `App.addListener("appUrlOpen", …)`. Beide zijn nodig: de eerste voor een cold start, de tweede als de app al open staat. Ruim de listener op in `onBeforeUnmount`.
- **Bevestigingslink:** de "Confirm signup"-mail linkt naar `emailRedirectTo` = `com.lijstjes.app://` (native) of de volledige pagina-URL (`origin` + `pathname`, web). Omdat `flowType` `implicit` is, zit het tokenpaar in de **hash** met `type=signup`. `useDeepLink` leest die hash, roept `setSession({ access_token, refresh_token })` aan en zet `setJustVerified(true)` — de gebruiker is daarna ingelogd en ziet de groene bevestiging.
- **Webvariant:** op het web gebeurt dezelfde redirect naar de volledige pagina-URL (dev-server `http://localhost:5173/`; GitHub Pages `https://sm4rtieqq.github.io/Lijsten/`), zodat registratie in `npm run dev` én in de PWA te testen is. De deep link `com.lijstjes.app://` werkt niet in een browser.
- **Gevolg:** de deep link werkt alleen waar de app geïnstalleerd is. Op een computer doet het scheme niets.
- **Wachtwoord herstellen:** `resetPasswordForEmail(email, { redirectTo: emailRedirectTo() })` — native `com.lijstjes.app://`, web de volledige pagina-URL. De recovery-sessie komt binnen als intent.
  - **Let op:** `supabase.auth.getSessionFromUrl()` bestaat **niet** als publieke API in de huidige `@supabase/auth-js` (`_getSessionFromURL` is `private`). Omdat `flowType` standaard `implicit` is, zit het tokenpaar in de **hash** van de herstellink. `useDeepLink.handleIncomingUrl` leest die hash zelf en roept de wel publieke `supabase.auth.setSession({ access_token, refresh_token })` aan. Verzin geen cast om de private methode toch aan te roepen.
  - `setSession` vuurt daarna `SIGNED_IN`, **niet** `PASSWORD_RECOVERY`. Daarom zet `useDeepLink` de vlag met `setRecovery(true)` uit `useAuth`, in plaats van op het event te wachten. `src/lib/supabase.ts` staat op `detectSessionInUrl: false`, zodat `useDeepLink` de enige plek is die de URL-hash leest en verwerkt.
  - **Onderscheid recovery vs. bevestiging:** `authLinkKind(url)` geeft `recovery` (`type=recovery`), `signup` (`type=signup`/`email_change`), `unknown` (een foutlink van Supabase: `error=access_denied` of `error_code=…`, zonder `type` en tokens) of `null` (geen auth-link, de app doet niets). Zonder dat onderscheid zou een bevestigingslink ten onrechte naar `ResetPasswordView` leiden.
  - **Mislukte link:** een foutlink (`#error=access_denied&error_code=otp_expired`, de gewone verlopen link), een link zonder tokenpaar of een `setSession`-fout zet `deepLinkProblem` in `useAuth` en sluit de verificatiepagina, zodat de inlogpagina de melding toont (§8.9). Een verbindingsfout (`isAuthRetryableFetchError`, of een uitzondering) wordt als `network` gemeld, niet als verlopen. `handleIncomingUrl` routeert op `authLinkKind`.
- **Geen SMTP-provider.** Bewust besluit: de herstel- en verificatiemail gaan via de standaardaflevering van Supabase, met een harde limiet van enkele mails per uur en een hoge kans op spam. De mail kan dus uitblijven. De UI meldt dit zonder technische termen als "rate limit" of "SMTP" en houdt voor het opnieuw aanvragen een cooldown aan.

### 8.12 PWA (Safari/iOS en webinstallatie)

Naast de Android-app kan dezelfde `dist/` als **PWA** worden aangeboden. Daar is **geen** Capacitor-schil voor nodig: het is de webapp + een manifest + een service worker, geïnstalleerd door de browser.

- **Bestanden:** `public/manifest.webmanifest`, `public/sw.js`, `public/icons/*` (192/512 + maskable + `apple-touch-icon` 180) en `public/favicon.svg`. De registratie staat in `src/pwa/register-sw.ts` (niet in dev, niet in de Capacitor-app, faalt stil).
- **`index.html`** bevat de iOS-meta's: `apple-touch-icon`, `apple-mobile-web-app-capable/status-bar-style/title`, `mobile-web-app-capable`, `theme-color` (volgt het thema, §8.20) en `viewport-fit=cover`, plus het inline themascript (§8.20).
- **Safari iOS:** installeren via **Delen → Zet op beginscherm**. `display: standalone` uit het manifest (plus de meta-tag) laat de app zonder browserchrome openen.
- **Veilige zones:** de app-shell in `App.vue` verrekent de safe-area-tokens (`--spacing-safe-*` in `tokens.css`, `env(safe-area-inset-*)`) in zijn padding (notch + home-indicator), voor desktop en via `max-sm:` voor mobiel. Wijzig beide reeksen samen; elementen met `fixed` bovenin gebruiken dezelfde tokens (bv. `top-safe-top`).
- **Deep links verschillen:** een browser kent `com.lijstjes.app://` niet. Op het web is `emailRedirectTo` daarom de volledige pagina-URL (`window.location.origin` **plus** `window.location.pathname`, zie §8.11), zodat een projectpagina onder `/Lijsten/` klopt. Voor de PWA moet dat **https-adres** in Supabase bij **Redirect URLs** staan (en in Site URL). Dat is dashboard-configuratie, geen code.
- **Offline:** Supabase-verkeer (andere origin) wordt **nooit** gecacht; de app-shell en de zelf gehoste fonts wel (de fonts na het eerste online bezoek, via de runtime-cache). De data is toch al offline-first (§7).
- **Service worker-versie:** verhoog `CACHE_VERSION` in `public/sw.js` wanneer de app-shell wijzigt, zodat oude caches worden opgeruimd.
- **Iconen:** de PNG's zijn gerasterd uit `public/icons/icon.svg` en `icon-maskable.svg` (ImageMagick). Wijzig de SVG en raster opnieuw; bewerk de PNG's niet met de hand.
- **Testen:** Firefox is bruikbaar om de webapp te testen, maar installeert geen PWA. Gebruik Chrome (desktop/Android) of Safari (iOS). `npm run preview:host` toont de build op je telefoon via het LAN (http → alleen lay-out; voor de echte installatie is HTTPS nodig).

### 8.13 Navigatie: laatst bezochte pagina en terugknop

- De app onthoudt per gebruiker de **laatst bezochte pagina**: het lijstenoverzicht, een open lijst, het takenoverzicht of een open takenlijst (`lijstjes:view:<userId>`, gezet door `setActiveList`/`setActiveTodoList`/`setActiveSection`). Bij opstarten, terugkeren naar de app/het tabblad en na synchroniseren blijft de gebruiker op die pagina.
  - **Formaat, leesbaar voor oudere versies** (`loadView`/`saveView`, LST-0041): lijstenoverzicht = geen key, een open lijst = het id als JSON-string (beide zoals vroeger), het takenoverzicht = `{"section":"tasks"}`, een open takenlijst = `{"section":"tasks","todoListId":"…"}` (LST-0051). Een versie van vóór LST-0041 accepteert alleen een string als lijst-id en landt bij Taken dus op het lijstenoverzicht; een versie van LST-0041/0050 leest alleen de sectie en landt op Taken. Een onbekende waarde → lijstenoverzicht. Een lijst openen zet de sectie op Lijstjes; terug uit een lijst komt op het lijstenoverzicht uit. De getoonde dag wordt **niet** onthouden: een takenlijst opent op vandaag.
  - **De weergave van een takenlijst** (LST-0088) staat in een eigen key, `lijstjes:todo-tab:<userId>` (`"overview"` of `"day"`, `loadTodoTab`/`saveTodoTab`), zodat het formaat van `lijstjes:view` gelijk blijft: oudere versies kennen de key niet en tonen de dagweergave. Eén keuze per gebruiker op dit toestel, voor al zijn takenlijsten (`activeTodoTab`/`setActiveTodoTab` in `useLists`). Ontbreekt hij of is hij onbekend → Per dag. `Open deze dag` telt als gebruik van Per dag.
- **Een andere pagina of sectie begint bovenaan (LST-0073).** De pagina's staan met `v-show` in één document; `App.vue` roept `window.scrollTo(0, 0)` aan als `activeListId`, `activeTodoListId`, `activeSection` of `activeTodoTab` (Overzicht of Per dag, LST-0088) verandert, anders erft het overzicht de scrollstand van de lijst (in liggend voorbij zijn kop, en dan start de swipe van §8.14 niet). Een update binnen de pagina (sync, item toevoegen) scrolt niet.
- Bestaat de onthouden lijst niet meer (lokaal verwijderd, of op een ander apparaat en binnengehaald door een pull), dan valt de app terug op het **overzicht**. Een verdwenen takenlijst valt terug op het **takenoverzicht**, maar pas als de takenlijsten op het apparaat bekend zijn (`todoListsKnown`): op een leeg apparaat vóór de eerste pull blijft het id staan en toont de pagina `Takenlijst ophalen…`.
- **Reageer in `App.vue` op het `user.id`, nooit op het `user`-object.** supabase-js vuurt bij elke terugkeer `SIGNED_IN`/`TOKEN_REFRESHED` met een nieuw object voor dezelfde gebruiker. Opnieuw hydrateren daarop toont het laadscherm en zette de app vroeger terug op het overzicht. Alleen een **andere** gebruiker (of uitloggen) reset en hydrateert.
- **Android-terugknop sluit de app nooit.** `App.vue` koppelt native `App.addListener("backButton", …)` via `useBackNavigation` (opruimen in `onBeforeUnmount`). Volgorde: (1) open dialoog sluiten (nieuw lijstje, verwijderbevestiging, taakdetail, niet verstuurde wijzigingen, Wat is er nieuw), (2) accountmenu sluiten, item-bewerken annuleren of (detailweergave van een lijst) een gewapende verwijderknop opheffen, (3) pagina van een takenlijst, alleen de getoonde weergave: op Per dag een open toevoegveld sluiten, dan een gewapende verwijderknop opheffen, dan een andere dag → vandaag (`TasksSection.handleBack`); op het Overzicht een gewapende verwijderknop opheffen, dan een andere keuze of periode → deze week met vandaag gekozen (`TaskCalendar.handleBack`). `TodoListDetailView` roept ze aan, zodat de volgorde vastligt, (4) pagina van een takenlijst → takenoverzicht, (5) takenoverzicht → lijstenoverzicht, detailweergave van een lijst → overzicht, (6) registratie-/verificatie-/herstelscherm → inloggen, (7) lijstenoverzicht of inlogscherm → `App.minimizeApp()` (naar het Android-startscherm; de app blijft draaien).
- Schermen registreren een handler met `registerBackHandler(fn)` in hun eigen `onMounted` en melden zich af in `onBeforeUnmount` (§5). Dialogen doen dat via `UiDialog`: die registreert bij het **openen** en meldt zich af bij het sluiten (en in `onBeforeUnmount`), zodat een open dialoog altijd de nieuwste handler is en een dichte dialoog nooit meetelt. Een handler geeft `true` terug als hij de terugknop heeft afgehandeld; de nieuwste handler gaat voor. De auth-schermen lopen via de fallback in `App.vue` (zelfde volgorde als de view-keuze).
- In de browser bestaat de terugknop niet; daar sluit **ESC** dialogen en het menu. Een klik buiten een dialoog (op de backdrop) sluit hem ook, zonder actie (`UiDialog`, beide dialogen).

### 8.14 Swipe omlaag synchroniseert (pull-to-refresh)

- Staat de pagina **helemaal bovenaan** (`window.scrollY === 0`), dan start een swipe omlaag een pull. Een ronde indicator in het oranje palet schuift mee met de vinger (met weerstand, half zo snel). Voorbij de drempel (64 px) wordt de spinner vol; **loslaten** start `syncWithServer()` (§7.4). De indicator draait tot de sync klaar is; de pill toont tegelijk zijn spinner en daarna groen of rood. Onder de drempel loslaten → terugveren zonder sync.
- Werkt in het overzicht én de detailweergave: één `PullToRefresh.vue` in `App.vue`, alleen voor een ingelogde gebruiker. De logica staat in `usePullToRefresh` (pure toestandsmachine, testbaar).
- **Touch-events, geen pointer-events:** bij pointer-events neemt de browser het gebaar over om te scrollen (`pointercancel`). `touchmove` is niet-passief zodat de pull `preventDefault` kan doen. Alleen touch: met een muis gebeurt niets (test in Chrome DevTools met touch-emulatie).
- Nooit starten vanaf een invoerveld, sleephandvat (`[data-drag-handle]`, `BLOCKED` in `PullToRefresh.vue`) of dialoog, en niet tijdens een lopende sync. Omhoog bewegen is gewoon scrollen.
- `overscroll-behavior-y: contain` op `html`/`body`, zodat Chrome/de PWA niet zelf de pagina herlaadt.

### 8.15 Slepen met een zwevende kopie

- Lijsten en takenlijsten (overzichten), items (detail) en taken (§8.18) worden herschikt door het **sleephandvat** vast te pakken. Daarna volgt een **zwevende kopie** van de hele kaart of het hele item de vinger/muis (`position: fixed`, lichte kanteling en schaduw). Het origineel blijft als half-transparante placeholder staan (`data-dragging`); een oranje lijn toont waar hij landt: naar beneden slepen → onder het doel (`data-drop="after"`), naar boven → erboven (`data-drop="before"`).
- **Pointer-events, geen HTML5 drag & drop.** HTML5-DnD toont als sleepbeeld alleen het handvat en werkt op Android (touch) onbetrouwbaar. De motor is `useDragMove` (sleep pas na 4 px beweging, doel via `elementFromPoint` + `data-drop-zone` en `data-drag-id`, automatisch scrollen bij de schermrand, ESC en `pointercancel` breken af); de aanroeper bepaalt met `accepts` welk doel geldt en met `onDrop` wat een drop doet. `useDragReorder` is daarop één container met alleen rijen als doel: bij loslaten `moveId` → `reorderLists`/`reorderTodoLists`/`reorderItems` (`list.reorder`/`todo_list.reorder`/`item.reorder`). Taken slepen over zones heen (§8.18).
- De kopie is dezelfde component (`ListCard.vue` / `TodoListCard.vue` / `ItemRow.vue` / `TaskRow.vue` met `ghost`), via `Teleport` in `<body>`, met `aria-hidden`, `inert` en `pointer-events: none` en **zonder** `data-drag-id`, zodat hij nooit als doel telt. Geen gekloonde DOM-nodes (§5).
- `touch-action: none` staat **alleen op het handvat**: elders blijven scrollen en de swipe omlaag (§8.14) gewoon werken.
- Na een echte sleep wordt de eerstvolgende klik ingeslikt (`SUPPRESS_CLICK_MS`), anders opent loslaten boven dezelfde kaart de lijst.

### 8.16 Lijsttitels: lengte en lettergrootte

- **Eén normalizer voor lijst- en takenlijsttitels (LST-0060):** `normalizeListTitle` (`src/lib/taskValidation.ts`): getrimd, 1 tot en met 24 tekens, met `Geef het lijstje een naam.` (takenlijst: `Geef de takenlijst een naam.`) en `De naam mag hooguit 24 tekens hebben.`. Dit geldt voor **hernoemen** (beide detailpagina's) en voor **nieuw** (beide dialogen). Een oude titel langer dan 24 tekens mag worden ingekort of gecorrigeerd, niet verlengd. Een nieuw lijstje met een lege naam krijgt geen standaardnaam meer (de eigenaar, d34): de dialoog `Nieuw lijstje` blijft open met `Geef het lijstje een naam.` in `role="alert"` (`aria-invalid` op het veld), net als `Nieuwe takenlijst`; de melding verdwijnt zodra je typt. `createNewList` geeft daarvoor een `TaskResult`. Een ongewijzigde titel stuurt niets (geen `list.update`); een ongeldige titel zet het veld terug; bij een volle opslag blijft de getypte naam staan met de rode regel (§7.5). Het overzicht toont `Lijstjes ophalen…` zolang de lijstjes op het apparaat niet bekend zijn (`listsKnown` in `useLists`: cache, gelukte pull of eigen lijstje), zoals `Takenlijsten ophalen…`.
- **Maximaal 24 tekens** voor een nieuwe of hernoemde titel: `maxlength` = `MAX_TITLE_LENGTH` uit `src/lib/titleSize.ts`, op het veld in de dialoog 'Nieuw lijstje' (`ListsOverview.vue`) en op de titel van de detailweergave (`EditableTitle.vue`). De database-check blijft **60** (`supabase/schema.sql`): geen migratie, oudere app-versies blijven werken. Het veld in `ConfirmDeleteDialog.vue` houdt `maxlength="60"`, anders is een oude lange titel niet meer over te typen.
- **Altijd één regel; de letter krimpt mee met de lengte.** Eén pure helper, `titleSize(title)`, bepaalt de stap voor de kaart (`ListCard.vue`) én de detailpagina, met dezelfde drempels: t/m 16 tekens `lg`, 17–20 `md`, vanaf 21 `sm`. Geen DOM-meting (§5). De stap staat in `data-title-size`; de stijl hangt daaraan (§9) en specs controleren dat attribuut.
  - Kaart: 24 / 20 / 16px (`text-xl` / `text-lg` / `text-base`).
  - Detailpagina: 40 / 36 / 28px op desktop (`text-4xl` / `text-3xl` / `text-2xl`), 36 / 28 / 24px op ≤ 520px (`text-3xl` / `text-2xl` / `text-xl`). Op de detailpagina volgt de stap het veld tijdens het typen.
- Realistische titels van 24 tekens passen op 360px. Titels van alleen brede letters (bv. 24× 'W') passen niet; die vallen terug op de ellips.
- **Oude titels langer dan 24 tekens** blijven werken: kleinste stap plus een ellips (kaart `truncate`, titelveld `text-ellipsis`). `maxlength` beperkt alleen het typen: focus en blur kappen een bestaande lange titel niet af.

### 8.17 Taken: "vandaag" en Niet ingepland (afgeleid, LST-0040)

- **Eén bron voor "vandaag":** `useToday()` (`src/composables/useToday.ts`) geeft de lokale datum `YYYY-MM-DD` als gedeelde `ref`. De klok ververst op **lokale middernacht** (een `setTimeout` naar de volgende kalenderdag via `msUntilNextLocalDay`, telkens opnieuw gezet; geen vaste 24 uur, i.v.m. zomertijd) en zodra het document weer **zichtbaar** wordt. Zoals §5 voorschrijft start en stopt de component de klok (`startClock()` in `onMounted`, de stopfunctie in `onBeforeUnmount`; alle gebruikers delen één timer en één listener, §11).
- **Per takenlijst (LST-0050).** Beide selectors krijgen een `todoListId` en kijken alleen naar de taken van die lijst: Niet ingepland en de rollover blijven binnen de lijst van de taak, een taak uit lijst A staat nooit in lijst B.
- **De rollover schrijft niets.** `unassignedTasks(tasks, todoListId, today)` (`src/lib/taskSelectors.ts`) toont in één lijst de taken zonder datum plus de **open** taken met `plannedDate < today`; `tasksForDay(tasks, todoListId, date, today?)` toont de open taken van die plandag plus de taken die op die dag zijn **afgerond** (`completedOn`). Met `today` staat een verlopen open taak niet óók op zijn oude dag. Beide sorteren op `position`, `createdAt`, `id`. Er komt geen outbox-operatie, geen cachewijziging en geen `markDirty` bij middernacht; de oorspronkelijke `plannedDate` blijft staan. Afgeronde taken rollen nooit door; uitvinken van een taak van een verleden dag laat hem door de regel in Niet ingepland landen (`setTaskCompleted` hoefde niet te veranderen).

### 8.18 Taken-sectie: takenoverzicht, pagina, dag en Niet ingepland (LST-0041, LST-0051)

- **Indeling** (research 05 §3, design check de eigenaar 2026-12-07): de titel volgt de sectie (`Mijn lijstjes` / `Mijn taken`). Onder de titel staat de oranje streep (`UiAccentLine`, dezelfde als op de lijstpagina), met direct ernaast een knop in de stijl van `< Alle lijstjes` (`UiButton` `text-muted`, de chevron erachter) met de titel van de andere sectie: `Mijn taken >` op Lijstjes, `Mijn lijstjes >` op Taken (`aria-label` `Naar Mijn taken` / `Naar Mijn lijstjes`: bevat de zichtbare tekst, en omdat Maestro de hele toegankelijke naam vergelijkt, blijft de markering `Mijn lijstjes` alleen de titel treffen), en rechts de pill. Het is een knop, geen link: hij wisselt state, geen URL. De sectieknop staat alleen op de twee overzichten. Beide overzichten hebben dezelfde kop (`mb-header-gap`).
- **Takenoverzicht** (`TodoListsOverview`, LST-0051, epic-besluiten 14–16): de takenlijsten als kaarten die er precies zo uitzien als de lijstkaarten. `ListCard` en `TodoListCard` delen `OverviewCard` (handvat, titel met `titleSize`, regeltje, pijl, prullenbak), en beide overzichten delen `OverviewEmpty`. Het regeltje telt de open taken: `3 open taken`, `1 open taak`, `Geen open taken` (alle open taken staan op het apparaat, besluit 7). Nieuw via de koppeling onder de kaarten (`+ Nieuwe takenlijst`, LST-0052) of de lege staat (`Nog geen takenlijsten` / `Maak een takenlijst`), met dezelfde dialoog als Nieuw lijstje (max. 24 tekens, §8.16); een nieuwe takenlijst gaat meteen open. Slepen zoals lijsten (§8.15), verwijderen zoals lijsten (§8.3, met het aantal open taken). Zolang de takenlijsten op dit apparaat niet bekend zijn (`todoListsKnown`) staat er `Takenlijsten ophalen…` in plaats van de lege staat.
- **Pagina van een takenlijst** (`TodoListDetailView`, LST-0051), zoals de pagina van een lijst: de naam als titelveld (hernoemen bij `change`, leeg zet de oude naam terug, `Naam van de takenlijst`), dan `< Mijn taken` met de pill op de plek van `< Alle lijstjes`, dan de keuze `Overzicht | Per dag` (`UiSegmented`, naam `Weergave van de takenlijst`, LST-0088; naast elkaar zolang de twee woorden passen, met een eigen grens, LST-0151) en de gekozen weergave van die lijst: `TaskCalendar` of `TasksSection` (`key` = id: een andere lijst begint in beide op vandaag). De eerste keer is dat Per dag, daarna de laatst gebruikte (§8.13). Beide blijven gemount zolang de lijst open is (`v-show`), zodat wisselen de getoonde dag en de periode laat staan; de getoonde weergave verschijnt met `animate-fade` (niet bij verminderde beweging), de naam, de terugrij en de keuze blijven stil. De verborgen weergave krijgt `active` = `false`: open detailvenster, gewapende verwijderknop en tint vervallen. `App.vue` toont hem bij `activeTodoListId` (in `useLists`, naast `activeListId`). Rechtsboven de pill staat het aantal open taken van deze lijst (LST-0074), met dezelfde tekst en telling als de kaart (`src/lib/openTasks.ts`); het ligt los boven de pill, zodat niets op de pagina verschuift.
- **Overzicht** (`TaskCalendar`, LST-0086/0087): vijf weken vanaf maandag van deze week, met pijlen vijf weken terug (tot de oudste pagina die binnen het 90-dagenvenster valt, §7.4: alles werkt offline) of vooruit. Per dag het aantal open taken, of een vinkje als alles af is; daaronder `Niet ingepland`. Een tik kiest een dag en toont zijn taken eronder (hooguit 8, dan `Toon alle …`), met dezelfde `TaskRow` zonder handvat: afvinken, wijzigen en verwijderen kan, slepen en toevoegen niet. Wat een synchronisatie veranderde is 2 s getint. `Open deze dag` wisselt naar Per dag op die datum (`TasksSection.openDate`), begint bovenaan en zet de focus op de dagkop. Toestand in `useTaskCalendar(todoListId, changedDays)`; bladeren laat de keuze staan. Na middernacht schuift de keuze mee als hij vandaag was; ligt de gekozen dag voorbij de oudste pagina, dan wordt het vandaag.
- **Dag** (`TasksSection`): de dagkop over de volle breedte: `<` en `>` aan de randen, de dag ertussen in twee regels (de eigenaar): de weekdag met hoofdletter (`Maandag`) en daaronder klein `07-12`, met het jaar alleen buiten dit jaar (`07-12-2025`, `formatDayHeader`); de kop heeft als naam `maandag 07-12` (`formatDayLabel`). Onder die rij `Terug naar vandaag` (LST-0051; de eigenaar: tekst zonder pijltje; `UiButton` `text-muted`, `data-testid="day-today"`). Op vandaag is hij `inert`, `aria-hidden` en onzichtbaar, maar houdt hij zijn plek, zodat de taken eronder niet verspringen; de pijlen staan verticaal gecentreerd op de dag (`data-testid="day-row"`). Na `Terug naar vandaag` gaat de focus naar de datum (de knop zelf wordt onbereikbaar). `Terug naar vandaag`, de sectieknop en `< Alle lijstjes`/`< Mijn taken` hebben een onzichtbaar klikvlak van 44px hoog. Dan de taken van die dag, `+ Taak toevoegen`, en altijd `NIET INGEPLAND (n)` met een eigen `+ Taak toevoegen`. Een takenlijst opent op vandaag.
- **Toestand** in `useTaskDay(todoListId)` (niet gedeeld, geen DOM): de getoonde dag, `dayTasks` (`tasksForDay(…, today)` plus een geladen oudere dag), `unassigned`, en het laden van oudere dagen. Na middernacht schuift de getoonde dag mee als hij vandaag was; een andere dag blijft staan. `TasksSection` start de klok van `useToday` (§8.17).
- **Rijen** (`TaskRow`): vinkje (`UiCheck`), naam, en een klein meta-tekstje: `was: 04-12` bij een doorgerolde taak (de dag van de dagkop, `formatShortDay`; naam `Was gepland op vrijdag 04-12`) (`data-rolled-over`), het tijdstip van afronden (`14:02`) bij een afgeronde (`data-done`). De volgorde is alleen `position`: een afgeronde taak zakt niet. Tikken op de naam vinkt af en nog eens tikken maakt dat ongedaan, net als het vinkje en als bij een item (LST-0079); de naam is gewone tekst, geen knop, zodat toetsenbord en schermlezer maar één vinkje tegenkomen. Links van de prullenbak staat het potlood (`UiIconButton` `ghost` met `IconPencil`, dezelfde knop als bij een item; `Taak bewerken: <naam>`): het meldt `open` in één tik, zonder bevestiging. `TasksSection` opent dan het taakdetail (§8.19), en bij sluiten keert de focus terug naar het potlood (de native `<dialog>`). De meta is zichtbaar `aria-hidden` met de volle zin ernaast als `sr-only` tekst (niet als `aria-label` op een `span`). Vóór het vinkje staat het sleephandvat (`Sleep taak om te verplaatsen`, LST-0043).
- **Toevoegen** gaat naar de getoonde dag of, vanuit het eigen veld, naar Niet ingepland, achteraan het blok (`addTask` zonder `position`). Een verleden dag heeft geen toevoegrij (`canAddToShownDay`): een open taak met die datum zou meteen in Niet ingepland belanden. Er is hooguit één veld open; Enter laat het open voor de volgende taak, Esc sluit. Een geweigerde naam toont de NL-melding van `addTask` (`role="alert"`).
- **Slepen** (LST-0043, epic-besluit 12): `TasksSection` gebruikt `useDragMove` met vier zones (`data-drop-zone`): `day` (het hele dagblok), `unassigned` (het hele blok Niet ingepland) en de pijlen `prev`/`next`. Wat een drop doet staat op één plek, `planTaskDrop` (`src/lib/taskDrop.ts`):
  - binnen het eigen blok herschikken: `reorderTasks` → één `task.reorder` (`reorder_tasks`, met de terugval per rij);
  - naar het andere blok: `moveTask` → de datum van het doel (de getoonde dag, of `null` voor Niet ingepland), ingevoegd vóór de rij eronder of achteraan, als `task.update` plus één `task.reorder` van het doelblok (alleen als er andere taken verschuiven). Een doorgerolde taak op de dag krijgt zo die datum;
  - op een pijl: `moveTaskToDate` → de getoonde dag ±1, achteraan die dag (één `task.update`); de weergave blijft op de getoonde dag. Daarna licht de pijl 300 ms op (`data-flash`) en meldt een `role="status"` `Verplaatst naar dinsdag 08-12`.
  - Een dag van vóór het 90-dagenvenster staat alleen in `olderDays`, niet in de cache: daar biedt de sectie geen herschikking aan (`reorderTasks` kan die volgorde niet bewaren). Elke sleep maakt de `role="status"`-melding eerst leeg, zodat een tweede drop naar dezelfde dag opnieuw gemeld wordt.
  - Ontwerpkeuzes A–E (goedgekeurd door de eigenaar, 2026-12-07), elk op één plek om te zetten: B `ALLOW_MOVE_TO_PAST_DAY = false` (geen pijl naar een dag vóór vandaag, geen drop op een verleden dag behalve herschikken); C `ALLOW_MOVE_COMPLETED = false` (een afgeronde taak herschikt alleen binnen zijn dag).
  - Tijdens een sleep: `data-dragging` op de sectie; de dagkop plakt bovenaan (`sticky`, keuze A), zodat de pijlen bereikbaar blijven; elke zone die de taak aanneemt heeft `data-drop-target` (pijlen: oranje ring), de zone eronder `data-drop-active` (pijl gevuld, blok gestippeld omlijnd = achteraan, keuze D), een rij eronder `data-drop` (de oranje lijn; uit het andere blok altijd erboven). Boven een pijl is de kopie doorzichtig (`data-over-arrow`). De pijlen blijven `UiIconButton` met hun klikvlak van 44px.
- **Verwijderen** met de twee-staps knop (§8.6), één gewapende knop voor beide blokken; een andere dag, de taak die verdwijnt of de sectie verlaten heft hem op.
- **Oudere dagen** (vóór het 90-dagenvenster, §7.4) laadt `loadTasksForDay` bij elk bezoek; tijdens het laden `aria-busy` op de daglijst. Offline: `Oudere dagen zijn alleen online te bekijken.`; een andere fout toont de NL-tekst van `loadTasksForDay`. Een antwoord voor een dag die niet meer getoond wordt telt niet.
- **Lege staten:** `Niets gepland.` en `Alles is ingepland.`
- **Nog nooit opgehaald (LST-0077):** tot de taken van deze gebruiker één keer zijn opgehaald (`tasksKnown` in `useTasks`) zegt de app nergens dat er niets is. Op de kaart, op de pagina van de takenlijst en in plaats van de lege staten staat dan `Taken ophalen…`. Aantallen en vinkjes blijven daar weg: koppen zonder `(0)`, `Niet ingepland` en `Toon alle` zonder getal, lege dagvakken, en labels zonder `geen taken`. Taken die hier al zijn toegevoegd staan er wel. De verwijderdialoog van een takenlijst noemt dan ook geen aantal: `Verwijdert ook alle taken in deze lijst.` (LST-0110, §8.3). In `useTasks` schrijft alleen `saveCache` de taken-cache (`idMigration.ts` vervangt er enkel id's in en laat `tasks-partial` staan): `tasks-partial` gaat ervóór en verdwijnt pas als de opgehaalde taken zijn opgeslagen. Een weggegooid antwoord telt niet als opgehaald.

### 8.19 Taakdetail (LST-0042)

- **Openen:** het potlood op de rij (`TaskRow` meldt `open`, LST-0079) opent `TaskDetailDialog` in een `UiDialog`. `TasksSection` houdt alleen het id van de open taak bij en toont de dialoog met `v-if`: verdwijnt de taak uit beide blokken (verwijderd, of elders verhuisd en binnengehaald door een pull), dan sluit hij.
- **Velden:** Naam (1–160, verplicht), Beschrijving (`UiTextarea`, ≤ 2000; leeg → `null`), Datum (`UiDateField`, zie hieronder; wissen → Niet ingepland), Lijst (`UiSelect` met de takenlijsten van de gebruiker). Een geweigerde invoer toont de NL-melding van `updateTask` (`role="alert"`; bij een naamfout `aria-invalid` en `aria-describedby` op de naam, bij een melding over datum of lijst niet) en laat de dialoog open.
- **Alleen lezen:** `Aangemaakt`, `Laatst gewijzigd` en, alleen bij een afgeronde taak, `Afgerond`, als `07/12/2026, 14:05` (`formatDateTime`: de vorm van het datumveld plus de tijd, lokale tijd).
- **Datumveld** (`UiDateField`, LST-0051): een native `type="date"` toont de datum in de taal van browser of apparaat (op een Engelstalig toestel `12/07/2026`). Daarom staat de datum als `dd/mm/jjjj` in een knop (`07/12/2026`, of `Geen datum`; `formatDate`), met een wisknop (`Datum wissen`). De input zelf ligt onzichtbaar over de tekst (`opacity-0`, `tabindex=-1`, `aria-hidden`), zodat de kiezer daar opent. Met `showPicker()` (Chrome en WebView 99+, `data-picker="button"`) opent de knop de kiezer en laat de input tikken door (`pointer-events-none`); zonder (`data-picker="tap"`) vangt de input de tik zelf, wat op een toestel de native kiezer opent. Nooit focus op de input (hij is `aria-hidden`); na wissen gaat de focus terug naar de knop. De waarde blijft ISO; een waarde die de formatter niet kent, toont zichzelf.
- **Opslaan en Annuleren** zoals `ConfirmDeleteDialog` (`Annuleren` outline, `Opslaan` primair; Enter verstuurt). Opslaan is **één** `updateTask` met alleen wat veranderde, dus één `task.update`; zonder wijziging sluit hij zonder operatie (en dus zonder `updatedAt`-sprong). ESC, een klik buiten en de Android-terugknop sluiten zonder opslaan (`UiDialog`, §8.13: de terugknop sluit de dialoog vóór de sectie).
- **Verhuizen** (een andere lijst kiezen) behoudt de datum en plaatst de taak achteraan in de dag of in Niet ingepland van de doellijst (`updateTask`, LST-0050). Uit de getoonde lijst verdwijnt hij meteen.
- **Velden volgen de stand bij openen:** een wijziging van buiten (sync) overschrijft niet wat de gebruiker typt; alleen de tijden onderaan volgen de taak.

### 8.20 Weergave: licht en donker (LST-0053)

- **Keuze:** in het accountmenu (§8.8) een `UiSegmented` (`role="radiogroup"`, label `Weergave`) met `Licht`, `Donker` en `Systeem`; standaard `Systeem`. Een keuze geldt meteen en het menu blijft open. De gekozen knop heeft `aria-checked="true"`; pijltjes, Home en End kiezen (ARIA-radiopatroon). Passen de drie woorden niet naast elkaar (grote letter), dan staan ze onder elkaar; het menu houdt zijn breedte (LST-0138).
- **Per toestel:** de voorkeur staat in `lijstjes:theme` (`light` / `dark` / `system`), zonder userId (§7.1). Een onbekende of ontbrekende waarde is `system`; zonder werkende opslag geldt de keuze alleen in deze sessie.
- **Eén attribuut:** `<html data-theme="light|dark">` is altijd het **opgeloste** thema. `Systeem` volgt `prefers-color-scheme` live (`matchMedia`-`change`). De pure regels staan in `src/lib/theme.ts`; `useTheme` (gestart in `App.vue`, `onMounted`) past het toe.
- **Geen flits:** een klein inline script in `index.html` leest de voorkeur en zet `data-theme` en de `theme-color`-meta vóór de eerste paint, ook op het inlogscherm en het laadscherm. Het herhaalt de key, de media query en de twee papierkleuren van `theme.ts`; `theme.spec.ts` houdt die gelijk en voert het script uit.
- **Tokens:** `tokens.css` heeft na `@theme` een blok `:root[data-theme="dark"]` in de themalaag dat **elk** kleurtoken en elke schaduw een donkere waarde geeft (familie: het Casita-thema van Home Assistant: achtergrond `#1b1815`, kaart `#25211d`, tekst `#f3ece2`, accent `#f0804a`) en `color-scheme` zet. Componenten wisselen geen klassen. Een nieuw kleurtoken krijgt dus altijd ook een donkere waarde (`tokens.spec.ts`). Tekst op de accentkleur is `text-on-accent`: wit in licht, donker in donker (wit haalt op `#f0804a` geen AA).
- **Contrast:** het donkere thema haalt WCAG AA voor tekst (4,5) en bediening (3). Het lichte thema is ongewijzigd (zie de PR van LST-0053 voor de cijfers).
- **Android:** `useTheme` zet de iconen van status- en navigatiebalk met `SystemBars.setStyle` uit `@capacitor/core` (donker thema → lichte iconen), alleen native. Het native opstartscherm volgt de **toestelinstelling** (`drawable-night`, `drawable-port-night-*`, `drawable-land-night-*`), want de keuze van de app is pas bekend als de WebView draait; het laadscherm van de app (`SplashView`) volgt de keuze wel.
- **PWA:** de `theme-color`-meta volgt het thema (`#f7f1e8` / `#1b1815`); `manifest.webmanifest` blijft licht (een manifest kan niet wisselen).

### 8.21 Wat is er nieuw (LST-0082)

- **Popup** (`WhatsNewDialog`, `UiDialog size="sm"` met sluitknop): eyebrow `Versie x.y.z`, titel `Wat is er nieuw`, drie tot vijf regels (vette eerste woorden, dan één zin) en de knop `Sluiten`. De versie is die van de getoonde regels, niet altijd de draaiende. De regels zijn platte tekst, nooit HTML; backticks vallen weg.
- **Bron:** het blok `### In het kort` per release in `CHANGELOG.md` (regel per release: §10.2 stap 6). `vite.config.ts` leest het tijdens de build met `buildWhatsNew` en zet alleen de versie van `package.json` en de regels van **de nieuwste release met regels** in de app (`__WHATS_NEW__`, via `whatsNewData.ts`). De rest van de changelog, dus ook `Onder de motorkap`, komt nooit in de bundel. De kop `## [Nog niet uitgebracht]` telt niet mee. In de specs is de waarde leeg; een spec die regels nodig heeft, vervangt `whatsNewData`.
- **Vanzelf, één keer:** als die release nieuwer is dan de laatst geziene versie van deze gebruiker op dit toestel (`lijstjes:whats-new:<userId>`, §7.1). Wie een release oversloeg krijgt dus alsnog de nieuwste regels, ook als de draaiende versie `Geen` heeft. Is er niets onthouden, dan beslist de cache: wel lijstjes op het toestel → tonen (de update die dit bracht); geen cache (nieuwe installatie, nieuw toestel, na uitloggen) → de versie onthouden, geen popup. `App.vue` roept `prepareWhatsNew` daarom aan **vóór** `hydrate`, want de eerste pull vult de cache.
- **Waar:** op de pagina waarmee de app opent (overzicht, lijst of takenlijst), meteen na het laadscherm. Nooit over het laadscherm, inloggen, e-mailbevestiging of herstel (hij hangt in de tak van een ingelogde gebruiker, buiten de `v-show`-views) en nooit bovenop een andere dialoog. Pas als hij echt opent, telt de versie als gezien.
- **Vanuit het menu** (§8.8): altijd, met dezelfde inhoud. Het menu sluit eerst; na het sluiten staat de focus weer op de accountknop.
- Versies worden als getallen vergeleken (1.10.0 is nieuwer dan 1.9.0); een lagere versie dan de geziene opent niets. Volle of geblokkeerde opslag en een onleesbare waarde houden de start nooit tegen; hooguit komt de popup nog eens.

## 9. Stijl, conventies & kwaliteit

- **Prettier verplicht.** Bij elke wijziging aan bewerkte bestanden Prettier toepassen (`npm run format` of editor-integratie). Geen ongevormatteerde diffs.
- **Geen `console.log`** in productiecode (debug alleen tijdelijk, verwijderen voor commit). Dev-only `console.warn` achter `import.meta.env.DEV` is toegestaan en wordt becommentarieerd.
- **Tailwind CSS v4.** Alle styling staat in utility-klassen in de templates. `src/styles/main.css` is de enige ingang (`main.ts` importeert alleen dat bestand) en legt de laagvolgorde vast: `theme, base, components, utilities`. Een utility wint dus altijd. Importeer nooit CSS zonder laag.
- **Donker thema** (§8.20): elk kleurtoken heeft ook een waarde in het blok `:root[data-theme="dark"]` van `tokens.css`. Kies in templates nooit een kleur per thema (geen `dark:`-variant); de tokens wisselen.
- **Alleen tokens.** Kleuren, radii, lettergroottes, schaduwen, animaties en de safe-area-afstanden staan in `src/styles/tokens.css` (`@theme`). Er is **geen standaardpalet en geen standaardschaal**: `bg-orange-500` en andere losse kleuren leveren geen CSS op, en ook `rounded-2xl` of `shadow-xl` bestaan niet. Een nieuwe waarde wordt eerst een token, met een comment waarvoor hij is. Losse afstanden (`mb-[18px]`, `size-[46px]`) zijn toegestaan; losse kleuren, radii, lettergroottes (`text-[13px]`) en schaduwen niet. Een spec in `tokens.spec.ts` bewaakt dat, en dat elke `rounded-*`, `shadow-*` en `text-<maat>` die in de templates staat een token heeft.
- **De schaal** (LST-0031). Elke waarde in de app is een van deze stappen; kies de dichtstbijzijnde in plaats van een nieuwe toe te voegen.
  - **Radius:** `rounded-sm` 6px (vinkje, accentstreepje, kleine iconknop, menu-item), `rounded-md` 12px (knoppen, velden, iconknop, itemrij), `rounded-lg` 16px (kaart, popover, invoerformulier), `rounded-xl` 20px (dialoog, auth-paneel, lege staat), `rounded-pill` (pil en cirkel; ook voor ronde elementen, geen `rounded-full`).
  - **Regelhoogte:** `leading-row` 1.35 (regel in een lijst waarvan de naam mag afbreken), en voor de kalender `leading-compact` 1.1 en `leading-caption` 1.3.
  - **Lettergrootte:** `text-xs` 12px (bijschriften, eyebrows, synchronisatiestatus), `text-sm` 14px (knoppen, labels, meta), `text-base` 16px (itemtekst, invoer), `text-lg` 20px (pijl, kleine titel), `text-xl` 24px (kaart- en dialoogtitel), `text-2xl` 28px (h2, logoletter, middelgrote titel), `text-3xl` 36px (h1 en grote titel op mobiel), `text-4xl` 40px (h1 en titel op desktop). De tokens hebben geen regelhoogte; die erft van `html` of staat expliciet (`leading-…`; de kalender gebruikt `leading-tight` 1.25 en de tokens `leading-compact` 1.1 en `leading-caption` 1.3, LST-0087).
  - **Schaduw:** `shadow-sm` (invoerformulier, synchronisatie-indicator), `shadow-md` (zwevend: kaart-hover, popover, auth-paneel, sleepkopie, banner), `shadow-lg` (dialoog) en `shadow-focus` (focusring van velden).
- **Base-laag.** De base-laag van `main.css` bevat alleen globale regels: `body`, koppen, knoppen (tap-highlight, `touch-action`), `overscroll-behavior` (§8.14), de globale `:focus-visible`-ring in de accentkleur, en twee bewuste afwijkingen van preflight (`html { line-height: normal }`, `svg` inline). `@apply` alleen daar. Geen eigen klassen of componentlagen.
- **Primitives.** Knoppen, velden, dialogen, vinkjes, spinners, kopjes, de melding boven in beeld (`UiBanner`: groen met lijn, rood zonder), de rode regel onder een veld (`UiFieldError`) en de kalender (`UiWeekGrid` met een `UiDayCell` per dag, LST-0085) zijn `Ui*`-componenten in `src/components/ui`. Een keuze tussen weergaven is `UiSegmented` (Weergave in het menu, `Overzicht | Per dag` op een takenlijst, LST-0088). Het vinkje is één tekening, `IconCheck`, voor `UiCheck` en `UiDayCell`. Pagina's bouwen daarop en geven alleen layout- en tekstklassen mee. De varianten zijn een gewone `Record<Variant, string>`-klassenmap (geen `cva`, geen `tailwind-merge`).
- **Toestand via attributen.** Toestand staat in ARIA- of data-attributen en de stijl hangt daaraan (`aria-pressed:`, `aria-expanded:`, `data-[state=…]:`, `data-done`, `data-dragging`, `data-drop`), nooit in een toestandsklasse. Specs van schermen en features controleren die attributen, **nooit klassen**. Alleen de specs van een `Ui*`-primitive mogen diens eigen klassenmap controleren (dat is zijn uiterlijk-contract).
- **Zichtbaarheid:** `v-show`/`v-if` en `hidden`, geen `display`-klassen die per toestand wisselen. Een scherm dat verschijnt krijgt `animate-fade`.
- **Inline `style`** alleen voor waarden die pas tijdens het draaien bekend zijn (positie van de sleepkopie, de pull-indicator).
- **Touch targets:** 44×44px (`--spacing-touch`). Een kleinere knop krijgt een onzichtbaar groter klikvlak (doorzichtige padding of een pseudo-element), niet een grotere zichtbare knop (`UiIconButton`). Het klikvlak krimpt niet mee met een kleine lettergrootte in de browser (LST-0137): gebruik `touch`, of zet bij een stap van de spacing-schaal het minimum erbij (`after:min-h-touch`). `--spacing-touch-grow` (minstens 44 px, groeit mee met een grote letter) is voor de sync-pill (§7.4), het vinkje (`UiCheck`) en de ronde knop op een kaart (`ghost-round`). Bij die ronde knop steekt het klikvlak alleen onder de knop uit, niet erboven: daar ligt de sync-pill (LST-0149). Een klikvlak pakt nooit een tik af van de rij erboven of eronder.
- **Grote letter (Android, tot 2,0 keer):** de WebView vergroot elke tekst, ook in `px` en `rem`, maar een vak in `px`, `rem` of `em` groeit niet mee; alleen `ch` wel. Hangt de indeling af van of een tekst past, gebruik dan een container-query op een token in `ch` (`--container-…`, `@max-segments:`), zodat er met een gewone letter niets verandert. `tokens.spec.ts` koppelt elke grens aan de gemeten tekst. Een `placeholder` kan CSS niet wisselen: `AddInput`, `PasswordInput` en `NameInput` maken de lange hint doorzichtig en tonen een korte in een tekst met `aria-hidden` (LST-0138, LST-0147). Een dagvak van de kalender (`UiDayCell`) wordt dan hoger (`--spacing-day-count` voor de regel met het aantal), en past `1 jan` niet, dan staat er `1` (`--container-day-month`); de `aria-label` houdt de hele datum (LST-0150).
- **Omslagpunt:** het enige omslagpunt is 520px. Desktop-first: `max-sm:` is ≤ 520px (`--breakpoint-sm: 521px`).
- **Fonts:** DM Sans en Playfair Display staan zelf gehost in `src/assets/fonts/` (woff2 + OFL) met `@font-face` in `src/styles/fonts.css`; gebruik daar altijd relatieve `url()` (de app draait onder `./` en onder `/Lijsten/`). Geen Google Fonts-link.
- **Prettier sorteert de klassen** (`prettier-plugin-tailwindcss`); `npm run format` regelt de volgorde.
- **Visuele wijzigingen:** vergelijk met screenshots van vóór de wijziging, desktop en 360px.
- **Comments:** alleen waar nodig om complexe logica uit te leggen (niet overbodig).
- **Git:** commit per afgeronde taak waar zinvol. `.gitignore` bevat `node_modules/`, `dist/`, `.env`, `.DS_Store`, Android build-artifacts, `*.keystore`, `*.jks` en `*.apk`.

## 10. Bouw, output & Android-export (gated)

### 10.1 Build-output directories

- **`dist/`** — productie-build van Vite. Dit wordt de `webDir` voor Capacitor. **NIET handmatig bewerken.**
- **`android/app/src/main/assets/public/`** — wordt door Capacitor gesynchroniseerd vanuit `webDir`. **NIET handmatig bewerken.** Alleen via `npx cap sync android` na build.
- ~~`www/`~~ — legacy output, **verwijderd** in fase 4. Komt niet meer voor.
- **Android-splash:** `android/app/src/main/res/drawable*/splash.png` (11 bestanden, via `AppTheme.NoActionBarLaunch`) heeft achtergrond beige `#D9C6B0`, gelijk aan het launcher-icoon; het gecentreerde logo is ongewijzigd (LST-0032). Daarnaast staan er 11 donkere varianten in `drawable-night`, `drawable-port-night-*` en `drawable-land-night-*` (hetzelfde logo op `#1B1815`), voor een toestel in donkere modus (§8.20, LST-0053). Wijzig je het logo, maak dan beide reeksen opnieuw.

### 10.2 Android-export (alleen na akkoord)

De Android `.apk` export gebeurt **alleen nadat de gebruiker expliciet zegt dat de webversie er goed uitziet**. Alle andere fasen zijn **volledig web**.

**Runbook bij export:**

1. **Controleer omgeving**
   - `ANDROID_HOME`/`ANDROID_SDK_ROOT` moeten wijzen naar `~/Android/Sdk`, of Gradle vindt de SDK via `android/local.properties`:
     ```properties
     sdk.dir=<pad naar de Android SDK>
     ```
   - Vereist: platform `android-37` (of hoger); Gradle haalt ontbrekende build-tools zelf op.
   - **Capacitor 9 (LST-0036):** Node 24+, Gradle 9.8.2, AGP 9.4.1, `compileSdk`/`targetSdk` 37 en
     `minSdk` **26** (Android 8.0; Android 7.x wordt niet meer ondersteund). `targetSdkVersion` staat
     alleen nog in `android/variables.gradle` (AGP 9 leidt hem af). `MainActivity` zet edge-to-edge aan
     (`EdgeToEdge.enable`); de safe-area komt uit `env(safe-area-inset-*)` (`src/styles/tokens.css`).
     De Cordova-module `capacitor-cordova-android-plugins` is weg uit `settings.gradle`/`app/build.gradle`
     (alleen nodig met een Cordova-plugin). R8 (`minifyEnabled`) staat bewust nog **uit** voor release;
     aanzetten vraagt een geteste release-build.
   - **JDK:** bouw met **JDK 21**, net als de CI. De systeem-`java` (OpenJDK 25) was te nieuw voor
     Gradle 8.14.3 / AGP 8.13 (`Unsupported class file major version 69`); met Gradle 9.8 / AGP 9.4 is
     Java 25 niet getest. Er is geen passwordless sudo om een JDK te installeren. Gebruik daarom bij
     elke Gradle-opdracht (ook `npm run android:build`) expliciet:
     ```bash
     JAVA_HOME=/opt/android-studio-for-platform/jbr ./gradlew ...   # JDK 21 (Android Studio JBR, bevat javac)
     ```
     `JAVA_HOME` zonder losse value (`JAVA_HOME=… ./gradlew`) werkt; zet hem niet permanent
     als je elders Java 25 wilt.

2. **Build web**
   - `npm run test` (groen), `npm run build` (moet slagen, typecheck clean)
   - `npm run preview` kort controleren (optioneel)

3. **Capacitor sync**
   - `npm run android:sync` (of `npx cap sync android`) — kopieert `dist/` naar Android

4. **Signing (release-keystore is aanwezig)**
   Er is een **eigen release-keystore** voor dit project:
   - Keystore: `<map buiten de repo>/.keys/lijstjes-release.jks` (**buiten** de repo),
     alias `lijstjes`, type `PKCS12`, RSA 2048, geldig 10.000 dagen.
   - Wiring: `android/keystore.properties` (staat in `.gitignore`) met `storeFile`,
     `storePassword`, `keyAlias`, `keyPassword`, `storeType`. `android/app/build.gradle` leest
     dit bestand en zet `signingConfigs.release` + `buildTypes.release.signingConfig`.
   - **Back-up:** bewaar de map `.keys/` (keystore **en** `keystore.properties`) op minimaal
     twee plekken (wachtwoordmanager + externe schijf/cloud). **Kwijt = nooit meer bijwerken
     onder dezelfde identiteit.**
   - **Nooit committen.** `.gitignore` blokkeert `*.jks`/`*.keystore`; `keystore.properties`
     staat er expliciet in.
   - Voor een **nieuwe** keystore elders geldt nog steeds: genereer **niet** automatisch,
     vraag de gebruiker actief en geef de waarschuwing over het kwijtraken.
   - **Play Store later:** gebruik dezelfde keystore als **upload key** + Play App Signing; de
     `applicationId` (`com.lijstjes.app`) ligt dan voorgoed vast.

5. **Bouwen APK/AAB** (vanuit `android/`, met `JAVA_HOME=/opt/android-studio-for-platform/jbr`)
   - **Release-APK (delen/distributie):** `./gradlew assembleRelease` →
     `android/app/build/outputs/apk/release/app-release.apk` (ondertekend met de release-keystore).
   - **Release-AAB (Play Store):** `./gradlew bundleRelease` →
     `android/app/build/outputs/bundle/release/app-release.aab`.
   - **Debug-APK (snel testen/sideload):** `./gradlew assembleDebug` (systeem debug keystore) of
     `npx cap run android`. Zonder `.env` toont de app "niet geconfigureerd"; de CI-APK van een `development`-push of handmatige run (`android-debug.yml`, artifact `lijstjes-debug-apk`) bevat Supabase en kan inloggen, de PR-APK niet (§10.4).
     De debug-app heeft applicationId `com.lijstjes.app.debug` en heet "Lijstjes (debug)": hij installeert naast de release-app (zelfde custom scheme, dus Android toont bij een link een keuzemenu).
     Tijdens de ontwikkeling gaat de debug-APK niet meer op een telefoon: `android-e2e.yml` test hem op een emulator en bewaart screenshots (§10.4, `docs/device-tests.md`). De telefoon komt alleen nog in de handmatige pass op de ondertekende release-APK, vóór `development` → `main`.
   - Ontbreekt `android/keystore.properties`, dan is er geen `signingConfig` en levert
     `assembleRelease` een **ongetekende** (niet-installeerbare) APK op. `npm run android:build`
     is de Capacitor-wrapper rond de release-build; bij voorkeur gebruik je de Gradle-commando's.

6. **Versienummer**
   - `versionName` en `versionCode` staan in `android/app/build.gradle`; **houd `package.json`'s `version` gelijk** aan de Android-versie (bv. `versionName "1.3.0"` + `versionCode 3` ↔ `package.json` `1.3.0` ↔ tag `v1.3.0`; de release-workflow vergelijkt de drie als exact dezelfde `X.Y.Z`-string, stap 8).
   - Verhoog het versienummer vlak vóór het bouwen, niet eerder.
   - **Schrijf bij elke release het blok `### In het kort`**, bovenaan de release in `CHANGELOG.md` (`## [X.Y.Z] — datum`). Dat is de tekst van de popup "Wat is er nieuw" (§8.21): **drie tot vijf korte regels** in gewoon Nederlands, elk in de vorm `- **Eerste woorden.** Eén zin.`, over wat de gebruiker merkt en zonder technische termen. Heeft de release alleen kleine fixes, schrijf dan als enige regel `Geen`; dan opent er geen popup. Een spec (`whatsNew.spec.ts`, dus `npm run test` en de release-workflow) faalt als het blok van de versie in `package.json` ontbreekt of niet klopt. De regel geldt na 1.6.0; oudere releases krijgen geen blok.

7. **Verifieren & artefact**
   - Verifieer met `apksigner verify --print-certs <apk>` (optioneel).
   - Het `.apk` wordt **niet** in de repo vastgelegd (groot bestand, en `*.apk` staat in `.gitignore`). Een lokaal gebouwde APK bewaar je alleen lokaal, volgens instructie van de gebruiker; de enige gedeelde plek is de GitHub Release uit stap 8.

8. **Release via GitHub Actions** (`.github/workflows/android-release.yml`)
   De workflow bouwt een ondertekende APK en publiceert die als GitHub Release; het lokale runbook hierboven blijft de terugvaloptie.
   - **Environment `android-release`** (_Settings → Environments_): required reviewer is de eigenaar (zelf-goedkeuren staat aan: er is één eigenaar), deployment-tags beperkt tot `v*`. De job wacht op een klik _Review deployments_ voordat de secrets beschikbaar zijn; dat is ook het akkoord uit de intro van §10.2.
   - **Environment-secrets** van `android-release` (`gh secret set <naam> --env android-release`), naast de bestaande repository-secrets `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY`:
     - `ANDROID_KEYSTORE_BASE64`: de release-keystore als base64 op één regel, te maken met `base64 -w0 <pad naar lijstjes-release.jks>`;
     - `ANDROID_KEYSTORE_PASSWORD`: het keystore-wachtwoord (`storePassword`);
     - `ANDROID_KEY_ALIAS`: de alias (`lijstjes`);
     - `ANDROID_KEY_PASSWORD`: het key-wachtwoord (`keyPassword`).
     - Wachtwoorden en alias: alleen printbaar ASCII, zonder voorloopspatie (Gradle leest `keystore.properties` als ISO-8859-1); de workflow weigert andere waarden.
   - **Akkoord eerst:** een tag start een Android-build en een publieke release. Tag en push dus pas nadat de gebruiker expliciet akkoord heeft gegeven (zie de intro van §10.2 en §13); een agent tagt nooit uit zichzelf. De environment-goedkeuring (_Review deployments_) is een tweede, technisch afgedwongen akkoord.
   - **Tagflow:**
     1. Verhoog `versionName`/`versionCode` (de workflow eist een hogere `versionCode` dan die van de vorige `v*`-tag) in `android/app/build.gradle` en `package.json` (zelfde versie, met het blok `### In het kort` in `CHANGELOG.md`, stap 6) op `development` en merge dat via een PR.
     2. Is een script in `supabase/` nieuw of gewijzigd sinds de vorige release (bv. `tasks.sql` in 1.6.0), voer het dan **vóór** de merge naar `main` in zijn geheel uit in de SQL Editor van het live project (de gebruiker; een agent raakt het live project nooit). De scripts zijn idempotent en aanvullend, dus de vorige versie blijft gewoon synchroniseren; de nieuwe versie zou zonder het script een deploy-gat hebben (§7.3).
     3. Merge `development` naar `main`.
     4. Tag de merge-commit op `main` als `vX.Y.Z` (gelijk aan `package.json`) en push alleen die tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
   - **Wat de workflow doet:** hij draait alleen op een pushed `v*`-tag (nooit op PR's, dus de secrets komen niet in PR-runs) en faalt vroeg als de getagde commit niet op `main` staat of als tag, `package.json` en `versionName` niet gelijk zijn. Daarna `npm ci`, `npm run test`, `npm run build`, `npx cap sync android` en `./gradlew assembleRelease` (Java 21). De keystore wordt tijdelijk in `$RUNNER_TEMP` gedecodeerd en `android/keystore.properties` wordt tijdens de run geschreven; beide worden in een `always()`-stap verwijderd. `apksigner verify` controleert de handtekening, waarna `gh release create vX.Y.Z lijstjes-X.Y.Z.apk --verify-tag --generate-notes` de release publiceert. De APK blijft in `android/app/build/outputs/` en komt nooit onder `public/` of `dist/`.
   - **Mislukt een run** (bijvoorbeeld een ontbrekend secret): verwijder zo nodig de tag (`git push origin :refs/tags/vX.Y.Z`), herstel de oorzaak en tag opnieuw; bestaat de release al, dan eerst `gh release delete vX.Y.Z --cleanup-tag`.

### 10.3 PWA-publicatie (GitHub Pages)

De PWA wordt **automatisch** gedeployed naar GitHub Pages door `.github/workflows/deploy-pages.yml` bij elke push naar `main` (of handmatig via _workflow_dispatch_). `main` krijgt alleen merges vanuit `development`, dus een deploy is altijd een release. Een handmatige run vanaf een andere branch slaat de workflow zelf over (`if` op de build-job); de environment `github-pages` laat daarnaast alleen deploys vanaf `main` toe.

- **Eenmalig instellen:** repo → _Settings → Pages → Build and deployment → Source: **GitHub Actions**_.
- **Secrets:** zet `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` als repository-secrets, anders bouwt de PWA zonder Supabase-config en toont de app een melding. De anon-key is publiek van nature (RLS beschermt de data), maar secrets houden de workflow schoon.
- **Adres:** `https://sm4rtieqq.github.io/Lijsten/`.
- **Waarom dit werkt zonder base-aanpassing:** `vite.config.ts` staat op `base: "./"` (nodig voor de Capacitor-WebView), dus assets én de service worker worden **relatief** geladen en werken ook onder een subpad. Verwijs in `index.html` naar publieke bestanden met een **root-absoluut** pad (`/manifest.webmanifest`); Vite zet dat met `base: "./"` om naar een relatief pad.
- **Supabase (dashboard):** zet `https://sm4rtieqq.github.io/Lijsten/` ook in **Site URL** en **Redirect URLs**, anders komt de bevestigings-/herstelmail niet terug in de PWA.
- **Volgorde:** de workflow draait eerst `npm ci`, `npm run test` en `npm run build`; een falende test of typecheck blokkeert de deploy.

### 10.4 CI (GitHub Actions)

Branchflow: `development` is de standaard- en integratiebranch; PR's gaan naar `development`. `main` bevat alleen releases en krijgt alleen merges vanuit `development`.

- **Voor elke push** draai je lokaal: `npm run lint`, `npm run typecheck`, `npm run test`, `npm run format:check`, `npm run build` en `npm run verify:data`.
- **`ci.yml` (check `checks`):** draait op elke pull request naar `development` of `main`, op elke push naar `development` (zo wordt ook het mergeresultaat gecontroleerd) en handmatig: `npm ci`, `lint`, `typecheck`, `test`, `format:check`, `build` en `verify:data`. Deze workflow gebruikt **geen secrets** (build en verify werken zonder Supabase-config; PR's vanaf forks krijgen geen secrets) en heeft alleen `contents: read`. Een nieuwe push annuleert de lopende run. ESLint (`lint`), Prettier (`format:check`) en `vue-tsc` zijn de statische controles.
- **Branch protection:** `main` is beschermd met de verplichte check **`checks`** (de job-id in `ci.yml`). Hernoem die job niet zonder de regel in _Settings → Branches_ mee aan te passen; dat is een repo-instelling en staat niet in de code.
- **`android-debug.yml`:** bouwt een debug-APK (`npm run build`, `npx cap sync android`, `./gradlew assembleDebug`, Java 21) op PR's en pushes naar `development` die `android/**`, `capacitor.config.json` of de workflow zelf raken, en handmatig (`gh workflow run android-debug.yml`). De APK staat 14 dagen als artifact bij de run. De build-stap krijgt `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` uit de repo-secrets **alleen buiten PR's** (expliciete guard op `github.event_name`, want een PR uit dezelfde repo ziet de secrets wel): de APK van `development` of een handmatige run kan inloggen (artifact `lijstjes-debug-apk`), de PR-APK niet (artifact `lijstjes-debug-apk-no-supabase`, toont "niet geconfigureerd"; die naam krijgt ook een run waarvan de secrets ontbreken). De stap-samenvatting meldt of Supabase erin zit. Verder geen secrets en dus geen release-keystore: de ondertekende release komt uit `android-release.yml`. De debug-APK heeft applicationId `com.lijstjes.app.debug` en installeert naast de release-app. Geen verplichte check.
- **`android-e2e.yml`:** draait de device-tests (`docs/device-tests.md` §2–§6, Android) met Maestro op een emulator: bij een push naar `development` die `src/**`, `android/**`, `capacitor.config.json`, `package-lock.json`, `index.html`, `vite.config.ts`, `public/**`, `.maestro/**` of de workflow raakt, en handmatig (`gh workflow run android-e2e.yml`; `-f reset_mail=true` vraagt ook een echte herstelmail aan). **Nooit op PR's**, want de flow-stap krijgt de secrets van het testaccount. Bouwt de debug-APK zoals `android-debug.yml` (zelfde guard op de Supabase-secrets), zet KVM aan en start `reactivecircus/android-emulator-runner` met API 35 `google_apis` x86_64, profiel `pixel_6`, hardwaretoetsenbord en een AVD-snapshotcache. `.maestro/run.sh` zet een hoge camera-uitsnede en gebarennavigatie aan en draait de flows in `.maestro/` (YAML, één per checklist-onderdeel); elke stap maakt een screenshot (artifact `e2e-screenshots`, één map per sectie; JUnit en logs in `e2e-report`).
  - **Secrets:** `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (build en flow-stap) en `E2E_EMAIL`/`E2E_PASSWORD` (alleen de flow-stap) van een **apart testaccount**, nooit een echt account. Ontbreken ze, dan slaat het script de flows die ze nodig hebben over, met een regel in de stap-samenvatting; dat faalt de job niet.
  - **Echte tokens zonder mail:** het script logt het testaccount in via de API (password grant) en opent daarmee herstel- en bevestigingslinks (`type=recovery`/`signup`). De tokens worden eerst gemaskeerd (`::add-mask::`), gaan alleen via `adb` naar de app (nooit naar Maestro) en het script wist rapport en screenshots als er toch een geheim of het e-mailadres van het testaccount in staat (de log noemt per treffer het bestand en de soort, nooit de waarde). De logcat die Maestro per flow bewaart, gaat nooit mee als artifact: een debug-build van Capacitor logt plugin-resultaten, ook deep-link-URL's met tokens. Geen screenshot met het accountmenu open of een ingevuld e-mailadres: de artifacts van deze publieke repo tonen het adres van het testaccount niet. Na afloop verwijdert het script alle lijsten en takenlijsten `E2E …` van het testaccount via de REST-API.
  - **Grenzen:** een herstel-link met een nep-token bewijst de routing en de melding bij een mislukte link (de app blijft op het inlogscherm, toont `Deze link is verlopen of al gebruikt…`, zonder ruwe fout); mailaflevering, de mail-app, het keuzemenu met de release-app, iOS en echte hardware blijven voor de handmatige release-pass. Eén run tegelijk over alle branches (één testaccount; een lopende run wordt niet afgebroken). Geen verplichte check; de job heeft een limiet van 30 minuten.
- **`android-release.yml`:** bouwt en publiceert de ondertekende release-APK als GitHub Release; draait **alleen** op een pushed tag `vX.Y.Z` (geen PR-trigger, want de signing-secrets mogen nooit in een PR-run). De tag moet op `main` staan en gelijk zijn aan `package.json` en `versionName`. Secrets en tagflow: §10.2 stap 8. Alleen deze workflow heeft `contents: write`, alleen op de release-job, die in de environment `android-release` (goedkeuring + environment-secrets) draait.
- **`supabase-sql.yml`:** voert op PR's die `supabase/**` raken (en handmatig) `schema.sql`, `verification.sql`, `reorder.sql` en `tasks.sql` in die volgorde **twee keer** uit op een lege container met het database-image van Supabase. Dat vangt syntaxfouten, verkeerde verwijzingen en scripts die niet idempotent zijn. Daarna telt hij de policies en functies, en bewijst hij met een negatieve test dat de checks van `tasks` (naam 1–160, beschrijving ≤ 2.000 tekens, `completed_at` en `completed_on` alleen samen, verplichte `todo_list_id`) en `todo_lists` (titel 1–60) foute waarden weigeren en dat een lijst verwijderen zijn taken meeneemt. Als ingelogde gebruiker (`authenticated` met een JWT-claim) bewijst hij dat een taak niet in andermans takenlijst kan, ook niet door te verhuizen. Tot slot zet hij een `tasks`-tabel van vóór LST-0050 terug: met een taak zonder lijst stopt `tasks.sql` met een melding (en laat de taak staan), leeg krijgt de tabel de verplichte kolom. Grenzen: het raakt het echte project niet (geen secrets), dus dashboard-instellingen en bestaande data worden niet gecontroleerd; de scripts voer je nog steeds zelf uit in de SQL Editor. Het kale image mist de kolom `auth.users.email_confirmed_at` (die komt van de Auth-service); de workflow voegt alleen die kolom toe.
- **`audit.yml`:** draait wekelijks (maandag) en handmatig `npm audit --omit=dev --audit-level=high`. Bewust geen PR-check en niet verplicht: een wijziging in de advisory-database kan een ongewijzigde commit rood maken. Bij rood: beoordeel de melding en los de afhankelijkheid op of leg de keuze voor aan de eigenaar.
  - **Triage LST-0027 (2026-12-07):** `@capacitor/cli` is bouwgereedschap en staat nu in `devDependencies` (vastgezet op `^8.5.2`, gelijk aan de Capacitor-major van `core`/`android`; een `latest`-tag trok de lock naar cli 9). `npm audit --omit=dev --audit-level=high` is daarmee groen. Lockfile-only bump via `npm audit fix` (geen `--force`, geen `overrides`): cross-spawn (critical) en `tar` naar 7.5.24 opgelost voor wat in-range kan. **Geaccepteerde rest (alleen dev/build, nooit in de app-bundel):** `tar` (high, via `@capacitor/cli`, vereist `^7`; fix pas in tar 8; ook `@capacitor/cli` 9.1.1 (LST-0036) vereist nog `tar@^7`, dus dit blijft geaccepteerd), en `glob`/`minimatch` (moderate, via `@vue/test-utils` → `js-beautify`; fix vereist een breaking `@vue/test-utils`-downgrade). Let bij lock-updates op weggevallen `libc`-velden bij native optionele pakketten.
- **`actionlint.yml`:** draait op PR's die `.github/workflows/**` raken. Het actionlint-archief staat vast op een versie en wordt met `sha256sum -c` geverifieerd voordat het draait.
- **Vastgepinde actions:** externe actions staan op een volledige commit-SHA met de versie als commentaar (`# vX.Y.Z`). `.github/dependabot.yml` houdt ze actueel (GitHub Actions, wekelijks) en opent npm-updates (wekelijks, minor/patch gegroepeerd, maximaal 3 open PR's), allemaal naar `development`. Majors van TypeScript en `@capacitor/*` worden genegeerd en bewust met de hand opgewaardeerd (Capacitor 9: LST-0036). Het image in `supabase-sql.yml`, de actionlint-versie en de Maestro-versie in `android-e2e.yml` (versie plus sha256 uit `checksums_sha256.txt` van de release) werk je met de hand bij.
- **Na een push:** volg de checks met `gh pr checks <n> --watch`; bij rood lees je de fout met `gh run view --log-failed`.

## 11. Lessons learned (niet opnieuw doen)

Deze fouten zijn in de legacy-code gevonden en inmiddels opgelost. De les is blijvend; de bestanden zijn weg.

| Fout (legacy)                                                | Les                                                                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Cross-user datalek via globale `localStorage`-key            | Altijd **per `userId`** scopen: `lijstjes:data:<userId>`, `lijstjes:queue:<userId>`. Bij uitloggen alles van die sessie wissen. |
| Destructieve sync: alles `DELETE` en opnieuw invoegen        | Per-entiteit operaties vanuit de outbox. Nooit een volledige snapshot in bulk wegschrijven.                                     |
| Laden zonder `owner_id`-filter                               | Filter **expliciet** op `owner_id = auth.uid()`; RLS is de tweede laag, geen vervanging.                                        |
| Supabase via CDN `<script>` in `index.html`                  | Importeer via npm zodat de Vite-bundle offline werkt in de Android WebView.                                                     |
| Dubbele globale click-handlers (`document.addEventListener`) | Vue events per component; één listener per zorg, en ruim hem op in `onBeforeUnmount`.                                           |
| `window.confirm` als bevestiging                             | Eigen component met toegankelijkheid, of (bij items) de twee-staps knop van §8.6.                                               |
| Registratie zonder e-mailverificatie                         | Bevestiging verplicht, afgedwongen in de database (§7.6).                                                                       |
| Ruwe technische fout (`TypeError`) in de UI                  | Fout afhandelen én mappen naar leesbare NL-tekst (§7.5).                                                                        |
| Oude CSS zonder laag naast Tailwind                          | CSS zonder laag wint van elke utility. Importeer CSS altijd in een laag (§9).                                                   |
| Code en schermspecs die op stijlklassen selecteren           | Selecteer op rol, label, `data-testid` of een ARIA-/data-attribuut; klassen veranderen bij elke restyling (§9).                 |

## 12. Definition of Done (per taak)

Een taak is pas afgerond als:

- [ ] Implementatie voldoet aan specificaties hierboven
- [ ] `npm run lint` schoon (exit 0; onderdrukken alleen met een `-- reden`)
- [ ] `npm run typecheck` schoon (geen typefouten)
- [ ] `npm run test` groen — inclusief tests voor de nieuwe of gewijzigde logica
- [ ] `npm run build` slaagt **zonder typefouten** (`vue-tsc -b` clean)
- [ ] `npm run verify:data` groen wanneer de data-laag is aangeraakt
- [ ] `npm run dev` draait, functionaliteit handmatig getest (web)
- [ ] Prettier toegepast op gewijzigde bestanden (`npm run format:check` schoon)
- [ ] Geen `console.log` in productiecode
- [ ] Bij een wijziging die de Android-app raakt: de run van `android-e2e.yml` op `development` is groen en de screenshots zijn bekeken (geen telefoon nodig; die komt alleen in de release-pass, `docs/device-tests.md`)
- [ ] Toegankelijkheid nagekeken waar relevant (focus, aria, ESC, `focus-visible`)
- [ ] Cross-user isolatie getest (inloggen als user A, uitloggen, inloggen als user B → geen data van A zichtbaar)
- [ ] Sync-behavior correct (outbox FIFO, retry/backoff, indicator toont juiste status)
- [ ] Bij auth-/registratiewijzigingen: negatieve test gedaan (onbevestigd e-mailadres kan niet inloggen; resend met cooldown)
- [ ] Taakregel in `docs/tasks.md` of het planbestand is **[x]** gezet (na succesvolle afronding)
- [ ] Code consistent met bestaande stijl en architectuur

## 13. Regels "Niet doen"

- **NIET** handmatig bewerken in `dist/` of `android/app/src/main/assets/public/`.
- **NIET** secrets committen (`.env`, keystores `*.jks`, `*.keystore`, wachtwoorden).
- **NIET** CDN scripts toevoegen (Supabase via npm); ook geen Tailwind Play CDN.
- **NIET** losse kleuren buiten de tokens gebruiken (`text-[#…]`, `bg-[rgb(…)]`); maak eerst een token (§9).
- **NIET** een nieuw los CSS-bestand of een eigen klasse toevoegen; gebruik utilities en de `Ui*`-primitives (§9).
- **NIET** voorbeeldlijsten toevoegen voor ingelogde gebruikers.
- **NIET** destructieve bulk-sync implementeren.
- **NIET** verificatie omzeilen: geen sessie of route die toegang geeft zonder bevestigd e-mailadres; "Confirm email" + RLS (`is_email_confirmed()`) zijn de grendel.
- **NIET** "Confirm email" uitzetten; dan is de eis "geen gebruik zonder verificatie" niet meer afdwingbaar.
- **NIET** verificatie-/recoverytokens in de URL laten staan, loggen of in `localStorage` bewaren.
- **NIET** een webhost opzetten voor de bevestigingslink; de deep link (`com.lijstjes.app://`) is daarvoor de route (§8.11).
- **NIET** een SMTP-provider instellen "om de herstelmail beter te maken"; het ontbreken daarvan is een bewust besluit (§8.11).
- **NIET** beloven in de UI dat de verificatie-/herstelmail altijd aankomt; de aflevering is beperkt (§8.11).
- **NIET** een tweede "je account is bevestigd"-mail beloven; die bestaat niet in de standaard Supabase-templates (de bevestiging gebeurt in de app).
- **NIET** ruwe foutmeldingen (`TypeError`, stack traces, databasefouten) aan de gebruiker tonen.
- **NIET** `window.confirm` of een dialog gebruiken om items te verwijderen — dat is de twee-staps knop (§8.6).
- **NIET** `border-radius: 50%` of `rounded-pill` op de item-checkbox; die is vierkant met afgeronde hoeken.
- **NIET** vóór akkoord van de gebruiker Android-builds/exports starten.
- **NIET** `[x]` zetten voordat de taak aantoonbaar af is.
