# Changelog

Alle noemenswaardige wijzigingen aan Lijstjes, nieuwste bovenaan.
Notatie: versienummer = `package.json` / Android `versionName` (`versionCode`).
Elke release vanaf 1.6.0 heeft een blok `### In het kort` voor de popup in de app: drie tot vijf
korte regels, of `Geen` (AGENTS.md §10.2, stap 6).

## [1.6.0] — datum volgt

**Oud:** 1.5.1 — `versionName "1.5.1"` (`versionCode 6`)
**Nieuw:** 1.6.0 — `versionName "1.6.0"` (`versionCode 7`)

### In het kort

- **Taken.** Naast je lijstjes maak je nu takenlijsten, met een kalender en een weergave per dag.
- **Donkere modus.** Kies in het menu voor `Licht`, `Donker` of `Systeem`.
- **Niet verstuurd.** Weigert de server een wijziging, dan zie je na een tik op de rode melding welke
  dat is.
- **Grote letters.** Staat de letter op je telefoon groot, dan past de tekst beter op je scherm.

### Taken (nieuw)

- Naast `Mijn lijstjes` is er nu `Mijn taken`. Wissel met de knop onder de titel:
  `Mijn taken >` of `Mijn lijstjes >`.
- Maak takenlijsten aan, hernoem, sleep en verwijder ze, net als lijstjes. Elke kaart toont
  hoeveel taken er nog open staan, en de pagina van de takenlijst ook.
- Een takenlijst heeft twee weergaven: `Overzicht` en `Per dag`.
  - `Overzicht` is een kalender van vijf weken met per dag hoeveel taken er open staan. Tik op een
    dag voor de taken van die dag, en op `Open deze dag` om hem in `Per dag` te openen.
  - `Per dag` toont één dag tegelijk, met `<` en `>` naar de vorige of volgende dag en
    `Terug naar vandaag`. Daaronder staat `Niet ingepland` voor taken zonder datum.
- Tik op een taak om hem af te vinken, en nog eens om dat ongedaan te maken. Met het potlood wijzig
  je naam, beschrijving, datum en takenlijst.
- Een open taak van een eerdere dag schuift vanzelf door naar `Niet ingepland`, met `was:` en
  de oude datum erbij. Een afgevinkte taak blijft op de dag waarop je hem afvinkte, met het
  tijdstip.
- Sleep een taak om de volgorde te wijzigen, naar `Niet ingepland` of terug, of op `<` of `>`
  naar een andere dag.
- Taken werken offline en synchroniseren zoals lijstjes. Afgeronde taken van de laatste 90
  dagen staan op je apparaat; oudere dagen zijn online te bekijken.
- De app onthoudt of je bij je lijstjes of je taken was, welke takenlijst open stond en welke
  weergave je het laatst gebruikte.

### Wat is er nieuw (nieuw)

- Na een update toont de app één keer een korte popup `Wat is er nieuw`, met de belangrijkste
  wijzigingen van die versie. Je leest hem altijd terug via `Wat is er nieuw` in het menu.

### Weergave

- Donkere modus: kies in het menu onder `Weergave` voor `Licht`, `Donker` of `Systeem`. Op
  `Systeem` volgt de app je telefoon, ook als die onderweg wisselt. De keuze geldt per apparaat.
- Heb je een grote letter ingesteld op je telefoon, dan wordt tekst niet meer afgeknipt in de titel
  van het overzicht, in het veld voor een nieuw item, in een wachtwoordveld en in het veld voor de
  naam van een nieuw lijstje. Past een tekst niet, dan gaat hij naar een tweede regel of staat er een
  kortere. Alleen op een heel smal scherm met de grootste letter past nog niet alles.
- Staat er een heel lang woord in een item, dan breekt het nu af. Eerder liep de tekst onder het
  potlood en het prullenbakje door, tot buiten de rij.
- `+ Nieuw lijstje` staat niet meer in het menu, maar onder de laatste kaart van het overzicht.
- Een andere pagina opent bovenaan, ook als je de vorige pagina had weggescrold.
- Op een lijstje past meer op je scherm: de items staan dichter op elkaar.
- Knoppen, velden, titels, kaarten en schaduwen hebben overal dezelfde maten en zien er daardoor
  iets anders uit. De knoppen met een potlood, prullenbak of kruisje zijn iets groter.
- De pijl op een kaart, het kruis in een venster en de plus zijn nu getekend, net als de andere
  iconen.
- Een kaart schuift niet meer omhoog als je er met de muis overheen gaat. De rand en de schaduw
  veranderen nog wel.
- Het kleine oranje opschrift boven een titel staat niet meer in hoofdletters: `Nieuw lijstje` in
  plaats van `NIEUW LIJSTJE`.
- Op een lege startpagina staat nu `Maak je eerste lijstje en houd alles bij.`
- Het opstartscherm van de Android-app is beige, net als het app-icoon. Staat je telefoon in
  donkere modus, dan is het opstartscherm donker.

### Lijstjes

- Een item leegmaken en bevestigen verwijdert het niet meer: de oude tekst blijft staan.
  Verwijderen doe je met de prullenbak.
- Een nieuw lijstje zonder naam heet niet meer vanzelf `Nieuw lijstje`: de app vraagt je om een naam.
- Op een leeg toestel staat er `Lijstjes ophalen…` tot je lijstjes binnen zijn, in plaats van
  `Nog geen lijstjes`.

### Bediening

- Slepen heeft geen dode plekken meer: laat je een item of kaart tussen twee andere los, dan landt
  hij waar de oranje lijn staat. Eerder gebeurde er dan niets.
- Het sleephandvat van een item pak je op je telefoon nu vanaf de rand van het scherm.
- Kleine knoppen, het vinkje, de tekst van een item en `Uitloggen` zijn makkelijker te raken, ook met
  een kleine letter in de browser.
- Wacht een verwijderknop op je bevestiging, dan annuleert de terugknop van Android eerst dat. Daarna
  ga je terug naar het overzicht.
- Een schermlezer leest bij elke verwijderknop voor welk lijstje of item je verwijdert.

### Synchroniseren

- Weigert de server een wijziging, dan opent een tik op de rode sync-pill het venster
  `Niet verstuurd`. Daar zie je welke wijzigingen niet verstuurd zijn, probeer je het opnieuw of
  gooi je een wijziging weg. Na `Weggooien` staat de versie van de server er weer.
- Een geweigerde wijziging houdt het ophalen van wijzigingen van je andere apparaten niet meer
  tegen.
- Is de opslag op je apparaat vol, dan zegt de app dat nu:
  `Opslag op dit apparaat is vol. Je wijziging is niet bewaard.` Wat je typte blijft staan. Eerder
  kreeg je geen melding en leek de wijziging bewaard.
- Wie heel veel lijstjes of items heeft, krijgt ze nu allemaal op elk apparaat. Eerder kon een deel
  ontbreken zonder melding.
- Sluit je de app terwijl hij een nieuw item verstuurt, dan komt wat je daarna aan dat item wijzigt
  ook aan. Eerder kon die wijziging verloren gaan, of kwam een verwijderd item terug.
- Zet je je lijstjes in een andere volgorde en verwijder je er daarna een, dan houden de andere de
  nieuwe volgorde.
- Verwijder je een nieuw item dat de server weigert, dan is daarmee ook de fout weg. Eerder bleef de
  synchronisatie rood.
- Zet je een item of taak in een lijst die je op een ander apparaat net verwijderde, dan komt die
  lijst na ongeveer een minuut terug, met alleen het nieuwe erin. Eerder bleef de synchronisatie rood.
- Het tijdstip in de sync-pill verspringt alleen nog als alles is verstuurd en opgehaald. Wijzig je
  iets terwijl de app gegevens ophaalt, dan komen de wijzigingen van je andere apparaten daarna
  vanzelf alsnog binnen.
- De spinner in de pill draait alleen nog zolang er iets loopt, en na een onverwachte fout blijft de
  pill rood tot de volgende poging.
- De sync-pill is beter leesbaar: de tekst is groter, en het tijdstip is `08/12/2026, 14:05`, of
  alleen `14:05` als het vandaag was. Op een smal scherm of met een grote letter toont de pill minder,
  zodat hij niet over de knop ernaast valt.
- Lijstjes die je in een browser op een niet-beveiligd adres (http) maakt, synchroniseren nu.
  Wijzigingen die daardoor bleven hangen, worden bij de volgende start hersteld.

### Inloggen

- Open je de app zonder verbinding nadat je sessie is verlopen, dan zie je meteen je lijstjes. Eerder
  kwam na zo'n 25 seconden laden het inlogscherm.
- Eindigt je sessie tijdens het versturen, of kan de app haar even niet verlengen, dan blijven je
  wijzigingen bewaard en gaan ze later alsnog weg. Eerder kon er een kwijtraken.
- Is het te druk op de server, of antwoordt een wifi-netwerk met een eigen webpagina, dan word je niet
  meer uitgelogd en blijft alles staan. De app probeert het later opnieuw.
- Log je uit zonder verbinding, dan ben je op dit apparaat ook echt uitgelogd. Eerder was je bij de
  volgende start weer ingelogd.
- Log je in met een ander account terwijl er nog een sync loopt, dan zie je meteen de gegevens van dat
  account, en niets van het vorige.
- Een verlopen of al gebruikte link uit een e-mail toont nu een melding:
  `Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.` Een herstellink kun je
  daar meteen opnieuw aanvragen.
- Op het scherm `Nieuw wachtwoord` heeft ook het veld `Wachtwoord herhalen` een oog-knop om het
  wachtwoord te tonen.
- De schermen voor inloggen en registreren zijn rustiger: onder `Lijstjes` staat een oranje streep in
  plaats van het oranje vlak met het vinkje.
- Het scherm na het registreren zegt nu `je account` en `e-mail` in plaats van `uw account` en
  `email`, net als de rest van de app.

### Android

- De Android-app vraagt nu minimaal Android 8.0. Op Android 7.x kun je deze versie niet meer
  installeren; een eerder geïnstalleerde versie blijft werken.

## [1.5.1] — 2026-11-18

**Oud:** 1.5.0 — `versionName "1.5"` (`versionCode 5`)
**Nieuw:** 1.5.1 — `versionName "1.5.1"` (`versionCode 6`)

### Weergave

- De sync-pill bedekt de titel niet meer. Op de lijstpagina staat hij naast `Alle lijstjes`, in
  het overzicht naast `OVERZICHT`.
- `Mijn lijstjes` wordt op een smal scherm niet meer afgekapt.
- Een lijsttitel is nu maximaal 24 tekens. Lange titels worden kleiner weergegeven, zodat ze op
  één regel passen. Bestaande langere titels blijven werken en eindigen op `…`.

### App-icoon

- Het lijstje in het app-icoon is kleiner en valt niet meer weg in de ronde hoeken van
  sommige telefoons. Ook het icoon op iPhone en in de webapp is iets kleiner.

## [1.5.0] — 2026-11-18

**Oud:** 1.4.0 — `versionName "1.4"` (`versionCode 4`)
**Nieuw:** 1.5.0 — `versionName "1.5"` (`versionCode 5`)

### Synchroniseren

- Synchroniseren loopt niet meer vast op `duplicate key`: een item dat al op de server stond,
  wordt herkend in plaats van steeds opnieuw geweigerd.
- Wijzigingen die je tijdens het synchroniseren maakt, gaan niet meer verloren.
- Met de app in meerdere tabbladen open wordt een wijziging maar één keer verstuurd.
- Bij een trage verbinding blijft synchroniseren niet meer hangen.
- Een wijziging die de server blijvend weigert, blokkeert de rest niet meer. Hij wordt apart
  bewaard en nooit weggegooid.

### Weergave

- De app ziet er hetzelfde uit, maar de opmaak is volledig vernieuwd (Tailwind).
- Lettertypes zitten in de app zelf, dus ook zonder internet klopt de letter.
- Een lange lijsttitel duwt de verwijderknop op een smal scherm niet meer buiten beeld.
- Een lang wachtwoord loopt niet meer onder het oogje door.
- De dialoog `Nieuw lijstje` sluit nu ook bij een klik buiten de dialoog.
- Ruimere tikvlakken voor de sync-pill en het afvinkvakje.
- Op een touchscreen blijft een item na een tik niet meer gemarkeerd.

### Android

- Het app-icoon is nu volledig beige, zonder witte rand.

## [1.4.0] — 2026-11-06

### PWA (Safari/iOS)

- De webapp is nu installeerbaar als PWA: manifest, service worker (app-shell offline),
  webapp-iconen en een apple-touch-icon.
- Op iPhone via Safari → **Delen → Zet op beginscherm**; opent zonder browserchrome
  (`display: standalone`) en respecteert de veilige zones (notch/home-indicator).
- Automatische deploy naar GitHub Pages (`https://sm4rtieqq.github.io/Lijsten/`).
- Let op: een browser kent `com.lijstjes.app://` niet; de verificatie-/herstelmail linkt op
  het web naar de volledige pagina-URL (origin + pad), dat adres moet in Supabase bij de Redirect URLs staan.

## [1.3.0] — 2026-10-11

**Oud:** 1.2.0 — `versionName "1.2"` (`versionCode 2`)
**Nieuw:** 1.3.0 — `versionName "1.3"` (`versionCode 3`)

### Registratie en account

- Open registratie: het uitnodigingssysteem is volledig verwijderd (tabellen, servertrigger en
  deep link). Iedereen kan nu zelf een account aanmaken; er is geen token meer nodig.
- E-mailbevestiging is verplicht. Na registreren toont de app het scherm `Er is een email
verzonden naar <e-mailadres>. Klik op de link in de mail om uw account te accepteren.` met de
  mogelijkheid een nieuwe verificatielink op te vragen (met 60 seconden cooldown).
- Inloggen zonder bevestiging wordt tegengehouden; de app verwijst dan naar het
  verificatiescherm in plaats van een technische fout te tonen.
- De bevestigingslink opent de app en logt direct in, waarna kort een groene bevestiging
  (`Je account is bevestigd.`) verschijnt. Wachtwoord herstellen blijft werken via dezelfde
  deep link, maar wordt niet meer verward met een bevestigingslink.
- De afdwinging gebeurt op de server: Supabase-instelling `Confirm email` staat aan en de
  toegangsregels van lijsten en items eisen een bevestigd e-mailadres (`is_email_confirmed()`),
  zodat een sessie zonder bevestiging niets kan lezen of schrijven.

### Weergave

- De inlogpagina heeft weer een `Registreren`-knop naar de registratiepagina.
- Op de registratiepagina heeft ook het veld 'Wachtwoord herhalen' nu een oogje om het
  wachtwoord te tonen of te verbergen, net als het wachtwoordveld.
- De bevestigingsdialoog bij het verwijderen van een lijst heeft knoppen van gelijke hoogte met
  kleinere tekst.
- Nieuw verificatiescherm met de instructie en de knop voor een nieuwe link.

### Kwaliteit

- Tests bijgewerkt en uitgebreid voor de nieuwe registratie-, verificatie- en deep link-logica.

### Android

- Voor het eerst een eigen **release-keystore**: de gedeelde APK is voortaan een ondertekende
  release-build in plaats van een debug-build, zodat toestellen updates kunnen installeren
  zonder de app eerst te verwijderen. De keystore ligt buiten de repository en is geback-upt.
- Versienummer opgehoogd naar 1.3.0 (`versionCode 3`).

## [1.2.0] — 2026-10-06

**Oud:** 0.1.0 — `versionName "0.1"` (`versionCode 1`)
**Nieuw:** 1.2.0 — `versionName "1.2"` (`versionCode 2`)

### Registratie en account

- Registratie op uitnodiging: alleen via een persoonlijke, eenmalige uitnodigingslink die na
  7 dagen verloopt; de controle gebeurt op de server, niet in de app.
- Deep link `com.lijstjes.app://invite?...` opent de app direct op de registratiepagina; in de
  browser te testen via `?invite=` of `#invite=`. Uitnodigingstokens verdwijnen meteen uit de
  URL en worden nergens bewaard.
- Nieuwe registratiepagina met vooringevuld e-mailadres en wachtwoord van minimaal 6 tekens, en
  nette Nederlandse meldingen bij een ongeldige of verlopen link.
- Wachtwoord herstellen is afgemaakt: de herstelmail opent de app op een pagina voor een nieuw
  wachtwoord. Bewuste beperking: zonder eigen mailserver kan de mail uitblijven; de app meldt
  dat zonder technische termen.
- Inlogpagina opgeschoond: geen registratieknop en geen losse hint over accountaanmaak meer.

### Items verwijderen

- Item verwijderen en 'Verwijder afgevinkt' werken met één knop: de eerste klik zet de knop
  oranje (armed), de tweede klik voert pas uit.
- Automatisch herstel na 5 seconden, bij ESC, bij het wisselen van tabblad en bij het wisselen
  van lijst.
- Altijd maar één knop tegelijk armed; de verwijderknop is ook zonder hover zichtbaar (touch).

### Synchronisatie

- Geen technische fouten meer in de UI: foutmeldingen worden vertaald naar leesbare Nederlandse
  tekst.
- De foutstatus is alleen nog een rode pill (`Fout bij synchroniseren`) die na 1,5 seconde
  inklapt tot een rode dot; er staat geen tekst meer onder de pill.
- Offline gaan maakt de status direct rood in plaats van te blijven hangen; terug online herstelt
  de app naar `Gesynchroniseerd`. Vastlopende verbindingen worden na 10 seconden afgebroken.

### Weergave

- Nieuw laadscherm bij het opstarten: apptitel `Lijstjes` met oranje streep en een spinner
  rechtsonder, niet scrollbaar.
- Accountmenu in vaste volgorde (`+ Nieuw lijstje`, `Account`, e-mail, `Uitloggen`); de
  accountknop is oranje zolang het menu open is.
- De blauwe tik-flits op Android is weg; de focusring blijft zichtbaar.
- De titel `Mijn Lijstjes` wordt niet meer afgeknipt (de onderkant van de 'j' blijft zichtbaar).
- Item-checkboxen zijn vierkant met afgeronde hoeken.
- De titelstreep van het laadscherm staat links uitgelijnd met de titel.

### Kwaliteit

- Automatische tests toegevoegd voor de nieuwe en gewijzigde logica.
- Versienummer opgehoogd naar 1.2.0 (`versionCode 2`).

## [0.1.0] — 2026-09-29

Eerste release na de herbouw van de app. De oude, losse versie is hiermee vervangen en de
restbestanden daarvan zijn verwijderd.

### Nieuwe basis

- App herbouwd op Vue 3 met strikte TypeScript-controle en een moderne build-stap.
- Gegevens gaan via Supabase (accounts + database); geen losse CDN-koppeling meer.
- Offline-first: wijzigingen belanden eerst in een wachtrij en worden daarna verzonden, dus
  werken zonder verbinding blijft mogelijk.
- Opslag is per gebruiker gescheiden, zodat accounts elkaars gegevens niet kunnen zien; het
  datalek uit de oude versie is opgelost.
- Lijsten en items worden één voor één toegevoegd, gewijzigd of verwijderd in plaats van alles
  in bulk te vervangen.
- Toegangsregels op de server voor lijsten en items, bovenop het filteren per eigenaar.
- Nieuwe accounts starten leeg; de oude voorbeeldlijsten zijn verdwenen.

### Lijsten en items

- Lijstoverzicht met lijstkaarten en een detailweergave met items: toevoegen, afvinken,
  verwijderen, afgevinkte items opruimen en slepen om te herordenen.
- Lijst verwijderen gebeurt vanuit het overzicht, met bevestiging door de exacte lijsttitel in
  te typen; de oude `window.confirm`-melding is weg.
- Sync-indicator met de status gesynchroniseerd / in wachtrij / fout en het tijdstip van de
  laatste geslaagde sync.

### Kwaliteit

- Datacontrole toegevoegd voor de opslag- en synchronisatielaag.

### Android

- Android-app via Capacitor; een debug-APK is gebouwd en lokaal bewaard (niet in de repository).
