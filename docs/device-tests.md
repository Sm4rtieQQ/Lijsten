# Device-tests — één checklist voor de telefoon

> **Standaard is de emulator-run (LST-0048).** De workflow `android-e2e.yml` draait §2–§6 (de
> Android-delen) met Maestro op een Android-emulator (API 35, notch en gebarennavigatie) bij elke
> push naar `development` die de app raakt, en op aanvraag. Je installeert tijdens de ontwikkeling
> niets meer op de telefoon: je bekijkt de screenshots.
>
> ```bash
> gh workflow run android-e2e.yml -R Sm4rtieQQ/Lijsten --ref development
> gh run list -R Sm4rtieQQ/Lijsten --workflow android-e2e.yml --limit 1   # run-id opzoeken
> gh run download <run-id> -R Sm4rtieQQ/Lijsten -n e2e-screenshots
> ```
>
> Het artifact `e2e-screenshots` (14 dagen) heeft één map per sectie: `00-apparaat`,
> `02-deeplink`, `03-navigatie`, `03-sync-slepen`, `04-notch`, `05-taken`, `06-weergave`. De stap-samenvatting van de run
> zegt per flow geslaagd, mislukt of overgeslagen (met de reden, bv. ontbrekende secrets
> `E2E_EMAIL`/`E2E_PASSWORD`). Een echte herstelmail aanvragen gebeurt alleen bij een handmatige
> run met `-f reset_mail=true`. Wat de emulator niet kan, staat per sectie bij "Handmatig".
>
> **De handmatige pass met de telefoon gebeurt één keer per release:** op de ondertekende
> release-APK, vóór de merge van `development` naar `main`, plus de iOS-PWA. Gebruik daarvoor
> deze checklist. §1 (Supabase-dashboard) blijft bij de eigenaar.

> Samenvoeging van de open device-tests van **LST-0028** (deep link en wachtwoord herstellen
> op Android) en **LST-0029** (navigatie, notch en home-indicator in de PWA en de Android-app).
> Eén zitting: eerst het Supabase-dashboard, dan de Android-app, dan de iOS-PWA.
> Elke regel eindigt op een vakje `[ ]` en de bron. **Vink hier af tijdens de test; de vakjes in
> de brondocumenten worden pas na afloop afgevinkt** (zie "Uitkomst").
>
> Bronnen: `task_02.md` (A6.7, H3a), `tasks_03.md` (1.4–1.6), `tasks_05.md` (N6, "Op het
> toestel"), `tasks.md` (#24 "op een apparaat").

## 0. Voorbereiding: de build kiezen

De debug-app (`com.lijstjes.app.debug`) installeert naast de release-app, als "Lijstjes (debug)"; je hoeft de release-app dus niet te verwijderen. Beide apps registreren de scheme `com.lijstjes.app`: kies bij het openen van een link de debug-app in het keuzemenu.

### Welke APK kan inloggen?

De workflow `android-debug.yml` bouwt de debug-APK met `VITE_SUPABASE_URL` en
`VITE_SUPABASE_ANON_KEY` uit de repo-secrets, **maar alleen buiten pull requests**:

- **Handmatige run (`workflow_dispatch`) of run na een push naar `development`:** de APK bevat
  Supabase (artifact `lijstjes-debug-apk`, alleen als de secrets er zijn; de stap-samenvatting van de run zegt "Supabase:
  geconfigureerd"). Bruikbaar voor sectie 2–4: deep link, wachtwoord herstellen en navigatie.
- **PR-run, of een run zonder secrets:** de APK heeft geen Supabase (artifact `lijstjes-debug-apk-no-supabase`, "niet
  geconfigureerd") en is alleen bruikbaar voor de lay-outtests (notch, home-indicator, splash).

Gebruik voor de device-tests dus Optie A hieronder (CI-APK, aanbevolen) en val terug op Optie B
(lokale build) als de secrets ontbreken of je een eigen branch test.

### Optie A: debug-APK uit CI, mét Supabase (sectie 2–4)

```bash
gh workflow run android-debug.yml -R Sm4rtieQQ/Lijsten --ref development
gh run list -R Sm4rtieQQ/Lijsten --workflow android-debug.yml --limit 1   # run-id opzoeken
gh run download <run-id> -R Sm4rtieQQ/Lijsten -n lijstjes-debug-apk
```

Het artifact `lijstjes-debug-apk` bevat `app-debug.apk` en blijft 14 dagen bewaard. Een run na
een push naar `development` (die `android/**`, `capacitor.config.json` of de workflow raakt)
levert hetzelfde artifact; zoek dan gewoon de laatste run op.

### Optie B: lokale debug-APK met Supabase (terugvalroute)

1. Zorg dat `.env` in de werkmap staat met `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY`
   (`.env.example` is de sjabloon; `.env` staat niet in git).
2. Bouwen (AGENTS.md §10.2; JDK 21 is nodig, de systeem-Java 25 is te nieuw):

   ```bash
   npm run build
   npm run android:sync
   cd android
   JAVA_HOME=/opt/android-studio-for-platform/jbr ./gradlew assembleDebug
   ```

3. De APK staat in `android/app/build/outputs/apk/debug/app-debug.apk`. Installeer hem op de
   telefoon (`adb install -r …` of via bestandsoverdracht; sideloaden moet aan staan).

### De PWA voor iOS

- Adres: <https://sm4rtieqq.github.io/Lijsten/>. Installeren in Safari: **Delen → Zet op
  beginscherm**.
- **GitHub Pages deployt alleen vanaf `main`.** De PWA toont dus de **laatste release**, niet
  `development`. Fixes die alleen in `development` staan (bv. de safe-area-fix voor de banner
  en de splash-spinner, LST-0045) zitten daar nog niet in. Noteer bij de iOS-tests welke versie
  je ziet.
- `npm run preview:host` laat een lokale build op de telefoon zien (alleen lay-out; http, dus
  geen PWA-installatie).

- [ ] Build gekozen en geïnstalleerd (APK met Supabase op de telefoon; PWA op beginscherm) — _task_02 H3a_

## 1. Supabase-dashboard (LST-0028 1.4 / 1.5 / 1.6)

Alleen jij doet dit in het dashboard; deze regels beschrijven de stappen. §1.4 en §1.6 zijn
op 2026-12-07 door de eigenaar gecontroleerd.

### 1.4 URL-configuratie (Authentication → URL Configuration)

- [x] **Site URL** is `com.lijstjes.app://` — _tasks_03 1.4_
- [x] **Redirect URLs** bevat `com.lijstjes.app://` — _tasks_03 1.4_
- [x] **Redirect URLs** bevat `http://localhost:5173` (webtests met `npm run dev`) — _tasks_03 1.4_
- [x] **Redirect URLs** bevat `https://sm4rtieqq.github.io/Lijsten/` (de PWA; de web-redirect is
      origin + pad, dus mét `/Lijsten/`) — _tasks_03 1.4, AGENTS.md §8.12_

### 1.5 Template "Confirm signup" (Authentication → Email Templates)

Niet mogelijk op het gratis plan; standaardtemplate. (Het eigen sjabloon onderaan
`supabase/verification.sql` blijft bewaard voor een betaald plan.) — _tasks_03 1.5_

### 1.6 Staat het SQL-script erin?

- [x] `supabase/verification.sql` is uitgevoerd: `rpc/is_email_confirmed` bestaat en
      `rpc/claim_invite` geeft 404 (op 2026-11-02 al zo gecontroleerd; bevestig het nog eens) —
      _tasks_03 1.6_
- [x] Authentication → Providers → Email: "Confirm email" staat **aan**. Noteer of "Allow new
      users to sign up" aan of uit staat (op 2026-11-02 **uit**: dan geeft registreren
      `Nieuwe accounts aanmaken is op dit moment niet mogelijk.`) — _tasks_03 1.3/1.6_
- [x] Een testgebruiker aanmaken lukt (zonder `no_active_invite`). Alleen te testen als signup
      tijdelijk aan staat; zet hem daarna terug — _tasks_03 1.6_

## 2. Deep link en wachtwoord herstellen (LST-0028, Android, APK uit optie A)

Gebruik een bestaand testaccount op een adres waar je de mail van kunt lezen.

**Automatisch (map `02-deeplink`):** een herstel-link met een **nep-token** (koude start en
draaiende app: de app komt naar voren, blijft op het inlogscherm, toont "Deze link is verlopen of al
gebruikt. Vraag een nieuwe aan." en geen ruwe fout; bewijst de routing en die melding, niet het herstel), een herstel-link met **echte tokens** van het testaccount (koude
start en draaiende app → scherm "Nieuw wachtwoord"), een bevestigingslink (groene melding onder de
notch) en, alleen met `reset_mail`, de melding na **Wachtwoord vergeten?**. **Handmatig:** of de
mail aankomt (en in de spam), de link openen vanuit de mail-app, het keuzemenu met de release-app
ernaast, en echt een nieuw wachtwoord opslaan en daarmee inloggen.

### Wachtwoord vergeten

- [ ] Inlogscherm → **Wachtwoord vergeten?** met het e-mailadres → de melding over de herstelmail
      verschijnt (zonder woorden als "rate limit" of "SMTP") — _task_02 A6.7_
- [ ] **Komt de mail aan?** Noteer ja/nee en na hoeveel minuten, en of hij in de spam stond. Zo
      niet: het vangnet (beheerder maakt een nieuw wachtwoord) is de route die telt — _task_02 H3a_
- [ ] De link uit de mail op de telefoon openen → de app opent op het scherm voor een nieuw
      wachtwoord (`ResetPasswordView`), niet op het inlogscherm — _task_02 A6.7_
- [ ] Nieuw wachtwoord instellen → je komt op het overzicht, ingelogd — _task_02 H3a_
- [ ] Uitloggen en inloggen met het nieuwe wachtwoord werkt — _task_02 H3a_

### Cold start versus draaiende app

- [ ] **Cold start via de link:** app volledig sluiten (uit de recente apps vegen), dan de
      herstellink openen → de app start en toont het nieuwe-wachtwoordscherm
      (`getLaunchUrl`) — _task_02 H3a_
- [ ] **Al draaiende app:** app open laten staan op het inlogscherm, link openen vanuit de
      mail-app → de app komt naar voren en toont het nieuwe-wachtwoordscherm (`appUrlOpen`) —
      _task_02 H3a_
- [ ] De link opent in de app en **niet** in de browser of een keuzescherm — _task_02 H3a_
- [ ] Bevestigingslink (alleen als signup aan staat): nieuwe registratie → verificatiescherm →
      link openen → je bent ingelogd en de **groene bevestiging "Je account is bevestigd."**
      verschijnt — _tasks_03 taak 4_
- [ ] **Groene bevestiging staat onder de notch/statusbalk**, niet erachter (LST-0045; alleen in
      een build mét die fix) — _tasks.md #24_

## 3. Navigatie (LST-0029, Android, APK uit optie A)

Zorg dat je ingelogd bent en minstens één lijst met een paar items hebt.

**Automatisch (mappen `03-navigatie` en `03-sync-slepen`):** alle vijf terugknop-gevallen,
terugkeren na het startscherm en na een koude start, een lijst die via de API "elders" is
verwijderd, swipe omlaag voorbij de drempel (overzicht en lijst) en onder de drempel (overzicht), de ingeklapte pill
aantikken (beoordelen op de screenshot) en slepen aan het handvat (lijst en item). **Handmatig:**
het gevoel van de gebaren halverwege (indicator en zwevende kopie volgen de vinger); Maestro legt
alleen vóór en na het loslaten vast.

### De vijf terugknop-gevallen (AGENTS.md §8.13)

Gebruik de Android-terugknop of het terug-gebaar.

- [ ] **1. Dialoog open** (nieuw lijstje of verwijderbevestiging) → terug sluit de dialoog, het
      scherm eronder blijft — _tasks_05 "Op het toestel"_
- [ ] **2a. Accountmenu open** → terug sluit het menu — _tasks_05 "Op het toestel"_
- [ ] **2b. Item aan het bewerken** in een lijst → terug annuleert het bewerken, de lijst blijft
      open — _tasks_05 "Op het toestel"_
- [ ] **3. Lijstdetail open** → terug gaat naar het overzicht — _tasks_05 "Op het toestel"_
- [ ] **4. Registratie-, verificatie- of herstelscherm** → terug gaat naar inloggen
      (uitgelogd; het herstelscherm bereik je via de link uit sectie 2) — _tasks_05 "Op het
      toestel"_
- [ ] **5. Overzicht of inlogscherm** → terug brengt je naar het Android-startscherm; de app
      **sluit niet** en staat nog in de recente apps — _tasks_05 "Op het toestel"_

### Terugkeren en opstarten

- [ ] Open een lijst, ga naar een andere app en kom terug → je zit nog op **dezelfde lijst** —
      _tasks_05 "Op het toestel"_
- [ ] Open een lijst, sluit de app helemaal en start hem koud → je zit weer op **dezelfde lijst**;
      het laadscherm verschijnt kort en verspringt niet naar het overzicht — _tasks_05 "Op het
      toestel"_
- [ ] Verwijder de lijst op een ander apparaat (of in Supabase), kom terug → de app valt terug op
      het **overzicht** (geen lege lijst) — _AGENTS.md §8.13_

### Synchroniseren en slepen

- [ ] **Swipe omlaag** helemaal bovenaan in het overzicht én in een lijst → ronde indicator
      volgt de vinger, loslaten voorbij de drempel start de sync, de pill toont spinner en dan
      groen — _tasks_05 "Op het toestel"_
- [ ] Onder de drempel loslaten → de indicator veert terug, geen sync — _AGENTS.md §8.14_
- [ ] **Pill ingeklapt aantikken** → gedrag zoals bedoeld in `tasks_05.md` (noteer wat je ziet) — _tasks_05
      "Op het toestel"_
- [ ] **Pill bij een fout of wachtrij** op een smalle telefoon (360px): zet het vliegtuig aan en
      wijzig iets → `Fout bij synchroniseren` of `In wachtrij` blijft binnen de rij op het
      beginscherm, in een lijst en in een takenlijst; de knop ernaast blijft op één regel en het
      aantal open taken is heel — _LST-0076_
- [ ] **Pill met grote tekst**: zet de lettergrootte van Android op de grootste stand en open de app
      → op het beginscherm, in een lijst en in een takenlijst valt de pill nooit over de knop
      ernaast en is geen datum of tijd half te zien; bij te weinig ruimte staat er minder of alleen
      de stip, en `Fout bij synchroniseren` eindigt op `…`. Draai de telefoon: er staat meteen weer
      meer — _LST-0115, LST-0124_
- [ ] **Slepen met de vinger** aan het handvat: een lijst in het overzicht en een item in het
      detail → zwevende kopie volgt de vinger, oranje lijn toont de plek, na loslaten klopt de
      volgorde en de lijst opent niet per ongeluk — _tasks_05 "Op het toestel"_

## 4. Notch en home-indicator (LST-0029)

Kijk in staand én, als de app dat toestaat, in liggend. Content mag nergens achter de notch,
het cameragat, de statusbalk of de home-indicator verdwijnen.

### Android-app (APK uit optie A of B)

**Automatisch (map `04-notch`, staand en liggend):** inlogscherm, overzicht, een lijst van 25
items tot de laatste regel, de swipe-indicator direct na het loslaten en het laadscherm (best
effort: het staat er maar even), op een emulator met hoge camera-uitsnede en gebarennavigatie.
**Handmatig:** echte uitsnedes en gebaargebieden van fabrikanten, en 3-knopsnavigatie.

- [ ] **Header en titel** beginnen onder de statusbalk/camera-uitsnede — _tasks.md #24_
- [ ] **Onderkant van een lange lijst:** de laatste regel is bereikbaar boven de
      navigatiebalk/het gebaargebied — _tasks.md #24_
- [ ] **Zijkanten (liggend):** tekst en knoppen staan niet achter de uitsnede — _tasks.md #24_
- [ ] **Swipe-indicator** verschijnt onder de statusbalk, niet erachter — _tasks.md #24_
- [ ] **Splash-spinner** (rechtsonder tijdens het laadscherm) blijft vrij van het gebaargebied
      (LST-0045) — _tasks.md #24_

### iOS-PWA (vanaf beginscherm geopend, geen Safari-balk)

Niet geautomatiseerd (geen iOS in CI): alleen in de handmatige pass bij een release.

- [ ] **Header en titel** beginnen onder notch/Dynamic Island — _tasks.md #24_
- [ ] **Onderkant van een lange lijst:** de laatste regel is bereikbaar boven de home-indicator —
      _tasks.md #24_
- [ ] **Zijkanten (liggend):** niets achter de notch — _tasks.md #24_
- [ ] **Swipe-indicator** verschijnt onder de notch — _tasks.md #24_
- [ ] **Splash-spinner** blijft vrij van de home-indicator (alleen zichtbaar als de PWA-build de
      LST-0045-fix heeft; anders noteren als "oude versie") — _tasks.md #24_
- [ ] **Groene bevestiging** (na een bevestigingslink, zie sectie 2) staat onder de notch
      (idem: alleen met LST-0045) — _tasks.md #24_
- [ ] Safari-balk komt niet terug en de pagina herlaadt niet bij swipe omlaag
      (`overscroll-behavior`) — _AGENTS.md §8.14_

## 5. Taken (LST-0041, LST-0043, LST-0050, LST-0088)

**Automatisch (map `05-taken`, ingelogd):** een takenlijst maken, vier taken toevoegen aan
vandaag (Een, Twee, Drie, Weg; nieuwe taken komen onderaan), de vierde afvinken en weer
ongedaan maken, hem verwijderen in twee stappen (eerst wapenen, dan bevestigen), een dag verder
(`Niets gepland.`) en `Terug naar vandaag`. Daarna sleept `run.sh` met `adb shell input swipe`
het handvat van Drie naar Een (de handvatten zitten niet als eigen element in de kaart van
Maestro; zie de opmerking bij `drag_item`); de flow `tasks-drag` controleert de nieuwe volgorde,
ook na een koude start. De flow `tasks-calendar` wisselt daarna naar `Overzicht`, kiest een lege
dag, opent die met `Open deze dag`, loopt de terugknop op beide weergaven na en controleert dat de
laatst gebruikte weergave blijft. De takenlijst heet `E2E <run> taken` en wordt na de run met de lijsten
opgeruimd (tabel `todo_lists`, de taken verdwijnen mee). Flows: `tasks-basic`, `tasks-drag`,
`tasks-calendar`.
**Handmatig:** slepen naar de pijlen en naar Niet ingepland, het detailvenster van een taak,
verleden dagen en het gedrag van de zwevende kopie onder een echte vinger.

- [ ] **Taak toevoegen** in vandaag en in Niet ingepland: het veld blijft open na Enter, Esc of
      terugknop sluit het — _LST-0041_
- [ ] **Afvinken** en weer ongedaan maken; **verwijderen** vraagt een tweede tik — _AGENTS.md §8.6_
- [ ] **Taak slepen met de vinger** binnen de dag, naar Niet ingepland en op een pijl (vorige/
      volgende dag): kopie volgt de vinger, de dagkop blijft staan, de taak komt op de juiste
      plek — _LST-0043, AGENTS.md §8.15_
- [ ] **Tik op de naam** van een taak vinkt hem af, nog een tik maakt dat ongedaan; er opent geen venster — _LST-0079_
- [ ] **Overzicht | Per dag:** de keuze onder `< Mijn taken` wisselt de weergave en blijft staan na
      een herstart; de dagvakken zijn met de vinger goed te raken — _LST-0088, AGENTS.md §8.18_
- [ ] **Potlood** op een taak opent in één tik het detailvenster; de terugknop sluit eerst dat venster — _LST-0042, LST-0079_

## 6. Weergave: donker (LST-0053)

**Automatisch (map `06-weergave`, ingelogd):** Donker kiezen onder `Account en acties` →
`Weergave` (de emulator staat op licht), het overzicht en een takenlijst in het donker,
koude start (de keuze blijft staan), en terug naar Systeem. Maestro meet geen kleuren: `run.sh` neemt een screencap, leest de helderheid van de
pagina-achtergrond (donker bij Donker, ook na een koude start, weer licht bij Systeem) en bewaart
die opname niet (het menu toont het e-mailadres, dus nooit een screenshot of rapportdump met het
menu open). De opties zelf staan in de UI-boom als `checkable=false`: `aria-checked` komt daar
niet doorheen. De kleuren beoordeel je op de screenshots. Flows: `theme-dark`, `theme-dark-view`, `theme-dark-reset`.
**Handmatig:** echt systeemthema van het toestel (Systeem volgt het mee, ook als je het
tijdens het gebruik wisselt), en of de statusbalk en navigatiebalk bij donker passen.

- [ ] **Donker:** tekst blijft leesbaar op elk scherm (overzicht, lijst, taken, dialogen) — _LST-0053_
- [ ] **Systeem** volgt het thema van het toestel, ook na wisselen terwijl de app open staat — _LST-0053_
- [ ] **Geen witte flits** bij een koude start in donker — _LST-0053_

## Uitkomst

Datum: …………………… Toestel(len) en Android/iOS-versie: ……………………………………………

Geteste build: ☐ ondertekende release-APK (release-pass) ☐ CI-APK met Supabase (dispatch/development) ☐ lokale APK met Supabase ☐ PR-APK (alleen lay-out) ☐ PWA (versie/release: ………)

| Onderdeel                             | Geslaagd | Mislukt | Opmerking |
| ------------------------------------- | -------- | ------- | --------- |
| 1. Supabase-dashboard (1.4/1.5/1.6)   | ☐        | ☐       |           |
| 2. Deep link en herstellen (LST-0028) | ☐        | ☐       |           |
| 2. Mail komt aan                      | ☐ ja     | ☐ nee   |           |
| 3. Navigatie, terugknop (LST-0029)    | ☐        | ☐       |           |
| 3. Swipe, pill, slepen                | ☐        | ☐       |           |
| 4. Notch/home-indicator Android       | ☐        | ☐       |           |
| 4. Notch/home-indicator iOS-PWA       | ☐        | ☐       |           |
| 5. Taken (LST-0041/0043/0050)         | ☐        | ☐       |           |
| 6. Weergave donker (LST-0053)         | ☐        | ☐       |           |

Fouten en vervolgacties: …………………………………………………………………………………………………………

Na afloop: vink de bijbehorende vakjes af in `task_02.md` (A6.7, H3a, "Deep link en herstelflow
getest"), `tasks_03.md` (1.4–1.6), `tasks_05.md` (N6, "Op het toestel") en `tasks.md` (#24 "op een
apparaat"), en zet de uitkomst bij LST-0028 en LST-0029 in Kendo.
