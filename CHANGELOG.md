# Changelog

Alle noemenswaardige wijzigingen aan Lijstjes, nieuwste bovenaan.
Notatie: versienummer = `package.json` / Android `versionName` (`versionCode`).
Elke release na 1.6.0 heeft een blok `### In het kort` voor de popup in de app: drie tot vijf
korte regels, of `Geen` (AGENTS.md §10.2, stap 6).

## [Nog niet uitgebracht]

### Wat is er nieuw (nieuw)

- Na een update toont de app één keer een korte popup `Wat is er nieuw`, met de belangrijkste
  wijzigingen van die versie. Je leest hem altijd terug via `Wat is er nieuw` in het menu.

### Opgelost

- Is de opslag op je apparaat vol, dan zegt de app dat nu:
  `Opslag op dit apparaat is vol. Je wijziging is niet bewaard.` Bij iets wat je typt staat de
  melding onder het veld en blijft je tekst staan; bij afvinken, verwijderen of slepen staat ze
  5 seconden boven in beeld. Eerder gebeurde er niets.
- Heropen je de app terwijl je opslag bijna vol is, dan staan de wijzigingen die nog verstuurd
  moeten worden er nog. Eerder kon je de oude stand zien, en ging een wijziging verloren zodra je
  hetzelfde item of dezelfde taak nog eens aanpaste.
- `Takenlijsten ophalen…` blijft bij een volle opslag niet meer staan als je nog geen takenlijsten
  hebt: je ziet `Nog geen takenlijsten` met de knop om er een te maken.
- Wijzig je een taak die je meer dan 90 dagen geleden afvinkte, dan staat hij na het heropenen van
  de app gewoon op zijn dag, ook als de wijziging nog niet verstuurd is. Eerder was de taak daar
  weg tot de wijziging verstuurd was.
- Wijzig je zo'n oude taak terwijl zijn dag nog laadt, dan zie je de nieuwe stand, ook als de
  wijziging meteen verstuurd wordt. Eerder kon de oude stand terugkomen tot je de dag opnieuw
  opende (LST-0107).
- Een wijziging die al verstuurd is terwijl je opslag vol was, staat er na heropenen zonder internet
  nog steeds. Eerder kon je de oude stand zien, kwam iets wat je had verwijderd soms terug, en
  overschreef je volgende aanpassing wat al verstuurd was. Is er na het versturen nog steeds geen
  plek, dan kan dit nog gebeuren tot de app de lijsten weer heeft opgehaald.
- Verplaats je een taak naar een andere takenlijst en verwijder je die lijst meteen daarna, dan blijft
  de taak weg. Eerder kwam hij na het synchroniseren terug in zijn oude lijst.
- Zet je je lijstjes in een andere volgorde en verwijder je er daarna een, dan houden de andere de
  nieuwe volgorde. Eerder sprongen ze na het synchroniseren terug als de nieuwe volgorde nog niet
  verstuurd was.
- Sluit je de app terwijl hij iets nieuws verstuurt, dan komt wat je daarna wijzigt of verwijdert ook
  aan. Eerder kon zo'n wijziging verloren gaan, of kwam een verwijderd item of een verwijderde taak
  terug.
- Mislukt het versturen terwijl je opslag helemaal vol is, dan wacht de app steeds langer voor hij het
  opnieuw probeert, en gaan je taken gewoon door als het bij je lijstjes misging. Eerder probeerde hij
  het elke 2 seconden opnieuw, en kon hij iets wat al verstuurd was nog eens versturen (LST-0119).
- Wat al verstuurd is, blijft ook staan als daarna iets anders niet verstuurd kan worden en je opslag
  bijna vol is. Eerder kon je na heropenen de oude stand zien, en zette je volgende aanpassing die
  oude stand terug (LST-0122).
- Sluit je de app terwijl hij een taak naar een andere takenlijst verstuurt, zet je de taak daarna terug
  en verwijder je die lijst, dan blijft de taak weg. Eerder kon hij na het synchroniseren terugkomen in
  de andere lijst (LST-0118).
- Verwijder je een nieuw item of een nieuwe taak die de server weigert, dan is daarmee ook de fout weg.
  Eerder bleef de synchronisatie rood, voor iets wat je niet meer zag (LST-0106, LST-0129).
- Maak je nieuwe lijstjes of takenlijsten terwijl je opslag bijna vol is en weigert de server er een,
  dan blijven ze na heropenen zonder internet in dezelfde volgorde staan. Eerder sprong de geweigerde
  naar boven (LST-0127).
- Maak je zonder internet een taak, zet je de taken in een andere volgorde en verplaats je de nieuwe
  taak daarna, dan blijft hij op de laatst gekozen plek staan. Eerder sprong hij na het synchroniseren
  terug naar de plek van daarvoor (LST-0099).
- Wacht een nieuwe volgorde van je taken op een taak die de server weigert, en verplaats je intussen een
  andere taak, dan blijft die op de nieuwe plek staan. Eerder sprong hij terug zodra de geweigerde taak
  alsnog lukte of je hem verwijderde (LST-0131).
- Dat geldt nu ook voor een nieuwe taak waarvan het versturen lukte terwijl je verbinding net wegviel:
  hij blijft op de laatst gekozen plek staan. Eerder kon hij terugspringen (LST-0143).
- Verwijder je een takenlijst met een taak die je meer dan 90 dagen geleden hebt afgerond, dan
  verdwijnt de lijst ook op je andere apparaten als de server een wijziging van die taak had
  geweigerd. Eerder kon de lijst daar blijven staan.
- Zet je een taak of item in een lijst die je op een ander apparaat net verwijderde, dan komt die lijst na
  ongeveer een minuut terug, met alleen het nieuwe erin. Eerder verdween de taak of het item van je
  scherm en bleef de synchronisatie rood (LST-0114, LST-0146).
- Verplaats of verwijder je een taak die de server weigerde, dan komt dat nu aan. Eerder bleef het wachten
  en bleef de synchronisatie rood (LST-0114).
- Staat er een heel lang woord in een item, dan breekt het nu af. Eerder liep de tekst onder het potlood
  en het prullenbakje door, tot buiten de rij (LST-0154).

### Taken

- De pagina van een takenlijst toont rechtsboven hoeveel taken er nog open staan, net als de
  kaart in het overzicht.
- Elke taak heeft een potlood waarmee je hem wijzigt. Tikken op de naam vinkt de taak nu af,
  en nog eens tikken maakt dat ongedaan, net als bij een lijstje.
- Een takenlijst heeft nu twee weergaven: `Overzicht` en `Per dag`. Het overzicht is een
  kalender van vijf weken met per dag hoeveel taken er open staan. Tik op een dag voor de
  taken van die dag, en op `Open deze dag` om hem in `Per dag` te openen. De app onthoudt welke
  weergave je het laatst gebruikte.
- Zolang je taken nog niet zijn opgehaald, staat er `Taken ophalen…` in plaats van
  `Geen open taken`, `Niets gepland.` of `Alles is ingepland.`, en staan er geen aantallen op
  de kaarten, in de koppen en in de kalender.
- Verwijder je een takenlijst terwijl je taken nog niet zijn opgehaald, dan staat er
  `Verwijdert ook alle taken in deze lijst.` in plaats van een te laag aantal.

### Weergave

- Heb je een grote letter ingesteld op je telefoon, dan is de tekst in het veld voor een nieuw item
  of een nieuwe taak niet meer afgeknipt. Past de lange tekst niet, dan staat er `Nieuw item` of
  `Nieuwe taak`.
- Ook de tekst in een wachtwoordveld is met een grote letter niet meer afgeknipt: past
  `Minimaal 6 tekens` niet, dan staat er `Min. 6 tekens`. Alleen op een heel smal scherm met de
  grootste letter past ook die niet helemaal.
- Met een grote letter staan `Licht`, `Donker` en `Systeem` in het menu onder elkaar, in plaats van
  over elkaar heen.
- Op de pagina voor een nieuw wachtwoord steken de velden en de knop met een grote letter niet meer
  naar rechts uit. Op een heel smal scherm met de grootste letter steken ze nog een klein stukje uit.
- Past de titel `Mijn lijstjes` of `Mijn taken` met een grote letter niet naast de menuknop, dan gaat
  hij naar een tweede regel. Eerder werd hij afgeknipt.
- Het voorbeeld in het veld voor de naam van een nieuw lijstje of een nieuwe takenlijst is met een
  grote letter niet meer afgeknipt: past het niet, dan staat er `Bijv. Feest` of `Bijv. Werk`.
- In de kalender staan de aantallen met een grote letter niet meer over de dagen eronder: de weken
  worden hoger. Past `1 jan` niet, dan staat er `1`.
- Het kleine oranje opschrift boven een titel staat niet meer in hoofdletters: `Nieuw lijstje` in
  plaats van `NIEUW LIJSTJE`.
- De knoppen met een potlood, prullenbak of kruisje zijn iets groter. Velden, knoppen, titels,
  rijen en kaarten staan een fractie anders, zodat de maten overal gelijk zijn.
- Een kaart van een lijstje of takenlijst schuift niet meer omhoog als je er met de muis overheen
  gaat. De rand en de schaduw veranderen nog wel.
- De pijl op een kaart, het kruis in een venster en de plus voor `Nieuw lijstje`, `Nieuwe takenlijst`
  en `Taak toevoegen` zijn nu getekend, net als de andere iconen. In de grote knoppen staat geen
  pijl meer (LST-0112).
- De kop boven de taken in de kalender en `Niet ingepland` staan in gewone letters:
  `Woensdag 30 december (2)` in plaats van `WOENSDAG 30 DECEMBER (2)` (LST-0112).
- Items en taken zijn nu even hoog, met evenveel ruimte ertussen, en het veld voor een nieuw item is
  even hoog als dat voor een nieuwe taak. Op een lijstje past zo meer op je scherm (LST-0113).
- `Opslaan` en `Annuleren` bij een taak zijn even hoog, met even grote letters (LST-0113).
- Op een lege startpagina staat nu `Maak je eerste lijstje en houd alles bij.` (LST-0113).

### Synchroniseren

- Wie heel veel taken, takenlijsten, lijstjes of items heeft, krijgt ze nu allemaal op elk
  apparaat. Voorheen kon de server het antwoord afkappen en ontbrak de rest zonder melding.
- Wijzig je iets terwijl de app gegevens ophaalt, dan komen de wijzigingen van je andere
  apparaten nu vanzelf alsnog binnen. Het tijdstip naast de pill verspringt dan pas als ze er
  zijn; voorheen telde zo'n sync als gelukt terwijl er niets was opgehaald.
- Mislukt het ophalen of het versturen, dan blijft het tijdstip van de laatste volledig gelukte
  sync staan. De ontbrekende gegevens komen vanzelf alsnog zodra versturen weer lukt of de
  verbinding terug is; daarna wordt de pill weer groen.
- Zijn je lijstjes verstuurd maar je taken niet, dan toont de app ook na opnieuw openen het
  tijdstip van de laatste volledig gelukte sync. Voorheen stond er dan een te nieuw tijdstip.
- De spinner in de pill draait alleen nog zolang er iets loopt. Wijzig je iets tijdens het
  versturen, dan zie je daarna meteen "In wachtrij" en kun je weer op de pill tikken; voorheen
  bleef de spinner staan. Tijdens een sync verspringt de pill ook niet meer tussendoor
  (LST-0121).
- Loopt een volledige sync vast op een onverwachte fout, dan blijft de pill rood tot de volgende
  poging. Voorheen werd hij amber (LST-0123).
- Log je in met een ander account terwijl er nog een sync loopt, dan worden de gegevens van dat
  account nu meteen opgehaald. Voorheen kwam er niets binnen tot de volgende sync (LST-0103).
- Eindigt je sessie tijdens het versturen, dan blijven de wijzigingen die nog niet zeker zijn
  aangekomen bewaard tot je weer inlogt. Voorheen kon er een kwijtraken (LST-0128).
- Kan de app je sessie even niet verlengen, dan blijven je wijzigingen in de wachtrij staan en
  gaan ze later vanzelf alsnog weg. Voorheen kon er een kwijtraken, en konden je takenlijsten tot
  de volgende sync van het scherm verdwijnen (LST-0130).
- Open je de app zonder verbinding nadat je sessie is verlopen, dan zie je meteen je lijstjes en
  taken. Voorheen kwam na zo'n 25 seconden laden het inlogscherm (LST-0132).
- Log je uit zonder verbinding, dan ben je op dit apparaat ook echt uitgelogd. Voorheen was je
  bij de volgende start weer ingelogd (LST-0133).
- Kreeg de app bij het verlengen van je sessie te horen dat het te druk was, of een webpagina van
  een wifi-netwerk als antwoord, dan werd je uitgelogd. Nu probeert ze het later opnieuw
  (LST-0134).
- Kwam er een antwoord van een wifi-netwerk in plaats van de server, dan telde een wijziging soms
  als verstuurd en konden je lijstjes en taken van het apparaat verdwijnen. Herkent de app zo'n
  antwoord, dan blijft nu alles staan en probeert ze het later opnieuw (LST-0135, LST-0136).
- Bij een fout of een wachtrij past de sync-pill op een smalle telefoon naast de knop in zijn rij.
  Bij `Fout bij synchroniseren` staat geen tijdstip meer, en bij `In wachtrij` alleen als de
  laatste sync vandaag was.
- Weigert de server een wijziging, dan opent een tik op de rode sync-pill het venster
  `Niet verstuurd`. Daar zie je welke wijzigingen niet verstuurd zijn, probeer je het opnieuw of
  gooi je een wijziging weg. Na `Weggooien` staat de versie van de server er weer.
- De tooltip van de sync-pill bestaat uit zinnen in plaats van stukken met een teken ertussen:
  `In wachtrij. Laatste sync: 08/12/2026, 14:05. 2 in de wachtrij.`
- Heb je een grote letter ingesteld, op je telefoon of in je browser, dan knipt de sync-pill de
  datum niet meer af en valt hij niet meer over de knop ernaast. Is er te weinig ruimte, dan toont
  hij minder: alleen de tijd, alleen de datum of alleen de stip. Dat geldt ook met een gewone letter
  op een heel smal scherm; op andere schermen blijft de pill met een gewone letter zoals hij was.
- Met een kleine letter in de browser blijft de sync-pill goed te raken met je vinger.

### Bediening

- Ook andere kleine knoppen blijven met een kleine letter in de browser goed te raken: het vinkje,
  verwijderen op een kaart, de knoppen onder de titel, de weergave in het menu en het sleephandvat.
- De naam van een taak en `Uitloggen` zijn makkelijker te raken. Je ziet geen verschil.
- Ook de tekst van een item, het sleephandvat op een kaart en de sync-pill onder de accountknop
  zijn makkelijker te raken.
- Met een kleine letter in de browser sluit een tik op de onderrand van de accountknop het menu weer.
- Slepen heeft geen dode plekken meer: laat je een item, taak of kaart tussen twee andere los, dan
  landt hij waar de oranje lijn staat. Eerder gebeurde er dan niets, of kwam een taak achteraan.
- Laat je een taak los boven de eerste taak, bijvoorbeeld op de kop `Niet ingepland`, dan komt hij
  vooraan.
- Het sleephandvat van een item of taak pak je op je telefoon nu vanaf de rand van het scherm.

### Inloggen

- Op het scherm `Nieuw wachtwoord` heeft ook het veld `Wachtwoord herhalen` een oog-knop om het
  wachtwoord te tonen, net als bij het aanmaken van een account.
- Het scherm na het registreren zegt nu `je account` en `e-mail` in plaats van `uw account` en
  `email`, net als de rest van de app.
- De schermen voor inloggen en registreren zijn rustiger: onder `Lijstjes` staat de oranje streep
  van het opstartscherm in plaats van het oranje vlak met het vinkje, en de ruimte tussen de velden
  en de knoppen is gelijk (LST-0112).

## [1.6.0] — 2026-12-08

**Oud:** 1.5.1 — `versionName "1.5.1"` (`versionCode 6`)
**Nieuw:** 1.6.0 — `versionName "1.6.0"` (`versionCode 7`)

### Taken (nieuw)

- Naast `Mijn lijstjes` is er nu `Mijn taken`. Wissel met de knop onder de titel:
  `Mijn taken >` of `Mijn lijstjes >`.
- Maak takenlijsten aan, hernoem, sleep en verwijder ze, net als lijstjes. Elke kaart toont
  hoeveel taken er nog open staan.
- Een takenlijst toont één dag tegelijk, met `<` en `>` naar de vorige of volgende dag en
  `Terug naar vandaag`. Daaronder staat `Niet ingepland` voor taken zonder datum.
- Een open taak van een eerdere dag schuift vanzelf door naar `Niet ingepland`, met `was:` en
  de oude datum erbij. Een afgevinkte taak blijft op de dag waarop je hem afvinkte, met het
  tijdstip.
- Tik op een taak om naam, beschrijving, datum en lijst te wijzigen.
- Sleep een taak om de volgorde te wijzigen, naar `Niet ingepland` of terug, of op `<` of `>`
  naar een andere dag.
- Taken werken offline en synchroniseren zoals lijstjes. Afgeronde taken van de laatste 90
  dagen staan op je apparaat; oudere dagen zijn online te bekijken.
- De app onthoudt of je bij je lijstjes of je taken was, en welke takenlijst open stond.

### Inloggen

- Een verlopen of al gebruikte link uit een e-mail toont nu een melding:
  `Deze link is verlopen of al gebruikt. Vraag een nieuwe aan.` Een herstellink kun je
  daar meteen opnieuw aanvragen.

### Weergave

- Donkere modus: kies in het menu onder `Weergave` voor `Licht`, `Donker` of `Systeem`. Op
  `Systeem` volgt de app je telefoon, ook als die onderweg wisselt. De keuze geldt per apparaat.
- Het opstartscherm van de Android-app is beige, net als het app-icoon. Staat je telefoon in
  donkere modus, dan is het opstartscherm donker.
- `+ Nieuw lijstje` en `+ Nieuwe takenlijst` staan niet meer in het menu, maar onder het
  overzicht, onder de laatste kaart.
- De tekst in de sync-pill is groter en beter leesbaar.
- Een andere pagina of sectie opent bovenaan, ook als je de vorige pagina had weggescrold.
- Afrondingen, lettergroottes en schaduwen zijn gelijkgetrokken; sommige elementen zien er
  daardoor iets anders uit.

### Lijstjes

- Een item leegmaken en bevestigen verwijdert het niet meer: de oude tekst blijft staan. Verwijderen doe je met de prullenbak.
- Op een leeg toestel staat er `Lijstjes ophalen…` tot je lijstjes binnen zijn, in plaats van `Nog geen lijstjes`.
- De Android-terugknop heft eerst een gewapende verwijderknop op, daarna ga je terug naar het overzicht.
- Een nieuw lijstje zonder naam krijgt geen `Nieuw lijstje` meer: de dialoog blijft open met `Geef het lijstje een naam.`, zoals bij een nieuwe takenlijst.
- Hernoemen volgt voor lijstjes en takenlijsten dezelfde regels (1 tot 24 tekens). Een naam die niet verandert, wordt niet opnieuw verstuurd.

### Synchroniseren

- Een wijziging die de server niet wil aannemen (en daarom is geparkeerd) houdt het binnenhalen van wijzigingen van je andere apparaten niet meer tegen. De geparkeerde wijziging zelf blijft staan zoals ze was, ook als je lijstje of taak op een ander apparaat verandert.
- Wissel je van account of log je uit terwijl er nog wordt gesynchroniseerd, dan komt er niets van het vorige account meer terecht bij het nieuwe.
- Is de opslag van je toestel vol, dan blijft je scherm gelijk aan wat er is opgeslagen: een wijziging die niet kan worden bewaard, verschijnt ook niet half op het scherm.
- Nieuwe meldingen bij een geweigerde wijziging: `Geen toegang tot deze gegevens.` en `De server kon deze wijziging niet verwerken.`
- Een mislukte wijziging zonder serverfout (bijvoorbeeld door een slechte verbinding) wordt weer samen met andere wijzigingen verstuurd, zodat je wachtrij sneller leegloopt.
- Verplaats je een taak naar een andere takenlijst en verwijder je daarna de oude lijst, dan blijft de taak bestaan, ook als je hem vóór het synchroniseren nog eens wijzigt.

### Taal en vorm

- De terugknop op de pagina van een takenlijst heet nu `Mijn taken` (was `Alle taken`).
- In het taakdetail heet het veld `Takenlijst` (was `Lijst`).
- Het tijdstip van de laatste synchronisatie ziet er uit als bij een taak: `08/12/2026, 14:05`, of alleen `14:05` als het vandaag was. Zonder seconden.
- Tekstknoppen (zoals `Verwijder afgevinkt` en de knop in een leeg overzicht) hebben een tikvlak van minstens 44 px hoog. Ze zien er hetzelfde uit en niets verschuift.
- Schermlezers horen `Lijstje … openen` en `Lijstje … verwijderen` bij een lijstjeskaart, en `Item verwijderen: …` bij een item.

### Onder de motorkap

- Lijstjes en taken die je in een browser op een niet-beveiligd adres (http) maakt,
  synchroniseren nu. Wijzigingen die daardoor bleven hangen, worden bij de volgende start
  hersteld.
- De database krijgt de tabellen voor taken en takenlijsten (`supabase/tasks.sql`). Oudere
  app-versies blijven gewoon werken.
- De Android-app draait op Capacitor 9 en vraagt nu minimaal Android 8.0. Op Android 7.x kun
  je deze versie niet meer installeren; een eerder geïnstalleerde versie blijft werken.
- Een testversie van de Android-app installeert naast de echte app, als `Lijstjes (debug)`.
- Grote schermonderdelen zijn opgesplitst in kleinere (zonder dat er iets verandert voor jou), en een paar onbetrouwbare Android-testflows zijn hersteld.
- Nieuwe controles bij elke wijziging (lint, tests, de SQL-scripts, en de Android-app op een
  emulator) en automatische updates van afhankelijkheden.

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
