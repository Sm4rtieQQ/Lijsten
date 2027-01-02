#!/usr/bin/env bash
# Draait de device-tests (docs/device-tests.md §2–§6) met Maestro op de
# emulator. Aangeroepen door .github/workflows/android-e2e.yml, binnen de
# emulator-stap (adb is verbonden met precies één emulator).
#
# Omgeving (uit de workflow):
#   E2E_OUT                     uitvoermap (screenshots/ en report/)
#   SUPABASE_BUILT              "true" als de APK de Supabase-config bevat
#   VITE_SUPABASE_URL/_ANON_KEY voor het inloggen van het testaccount via de API
#   E2E_EMAIL, E2E_PASSWORD     het testaccount (nooit een echt account)
#   RESET_MAIL                  "true": vraag een echte herstelmail aan
#
# Geheimen: het wachtwoord gaat alleen naar curl; de tokens worden eerst
# gemaskeerd (::add-mask::) en gaan alleen via `adb shell am start` naar de app.
# Maestro krijgt ze nooit, zodat ze niet in het rapport of de log komen. Aan het
# eind controleert het script dat ze nergens in de uitvoer staan.
set -euo pipefail

APP_ID="com.lijstjes.app.debug"
APK="android/app/build/outputs/apk/debug/app-debug.apk"
FLOWS="$(cd "$(dirname "$0")" && pwd)"
OUT="${E2E_OUT:?E2E_OUT ontbreekt}"
SHOTS="$OUT/screenshots"
REPORT="$OUT/report"
SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/stdout}"

RUN_ID="${GITHUB_RUN_ID:-0000}"
# Korte titels: Maestro typt in de WebView ruim een seconde per teken. De
# laatste vier cijfers van de run zijn uniek genoeg (er draait één run
# tegelijk). Het voorvoegsel `E2E ` gebruikt de opruimstap.
RUN_TAG="E2E ${RUN_ID: -4}"
LIST_MAIN="$RUN_TAG"
LIST_A="$RUN_TAG A"
LIST_B="$RUN_TAG B"
LIST_LONG="$RUN_TAG lang"
# Takenlijst (tabel todo_lists) voor de flows tasks-basic, tasks-drag,
# tasks-calendar en theme-dark-view.
TASK_LIST="$RUN_TAG taken"

HAS_SUPABASE=false
if [ "${SUPABASE_BUILT:-}" = "true" ] && [ -n "${VITE_SUPABASE_URL:-}" ] && [ -n "${VITE_SUPABASE_ANON_KEY:-}" ]; then
  HAS_SUPABASE=true
fi
HAS_LOGIN=false
if [ "$HAS_SUPABASE" = true ] && [ -n "${E2E_EMAIL:-}" ] && [ -n "${E2E_PASSWORD:-}" ]; then
  HAS_LOGIN=true
fi

FAILED=0
# Wat nooit in de uitvoer mag staan, met een soort voor de foutmelding (de
# waarde zelf wordt nooit getoond). Het e-mailadres is geen geheim, maar de
# repo is publiek.
SECRETS=()
SECRET_KINDS=()
add_secret() { # $1 = soort, $2 = waarde
  SECRET_KINDS+=("$1")
  SECRETS+=("$2")
}
ACCESS_TOKEN=""
REFRESH_TOKEN=""
USER_ID=""
if [ -n "${E2E_PASSWORD:-}" ]; then add_secret wachtwoord "$E2E_PASSWORD"; fi
if [ -n "${E2E_EMAIL:-}" ]; then add_secret e-mailadres "$E2E_EMAIL"; fi

# Maestro bewaart per flow de logcat van het toestel, en daarin stonden in run 3
# de tokens van de bevestigingslink. Een debug-build van Capacitor logt elk
# plugin-resultaat, dus waarschijnlijk ook de deep-link-URL (loggingBehavior
# "debug"; een release-build logt niets). De logcat gaat dus
# nooit mee als artifact. Maestro schrijft daarom in $RAW, buiten $OUT (ook als
# de job halverwege een flow wordt afgebroken, staat er dan niets in de
# uploadmappen). Na de flow zet run_flow de logcat in $LOGCAT en de rest in
# $REPORT; finish() meldt alleen in welke logtags een geheim stond en wist beide.
RAW="${OUT}-maestro"
LOGCAT="${OUT}-logcat"
mkdir -p "$SHOTS" "$REPORT" "$RAW" "$LOGCAT"
# Een flow die op de achtergrond draait (zie deeplink-verified) kan FAILED niet
# zetten; hij laat dit bestand achter.
FAILED_MARK="$OUT/.mislukt"
rm -f "$FAILED_MARK"

summary() { echo "$1" >> "$SUMMARY"; }

# --- Hulpfuncties -----------------------------------------------------------

# Eén regel in de samenvatting per stap: geslaagd, mislukt of overgeslagen.
record() { # $1 = stap, $2 = resultaat
  summary "| $1 | $2 |"
}

skip() { # $1 = stap, $2 = reden
  record "$1" "overgeslagen: $2"
  # Ook als annotatie, zodat een groene run met overgeslagen flows opvalt.
  echo "::warning::Overgeslagen: $1 ($2)"
}

# Draai één Maestro-flow. Screenshots komen in $SHOTS/<sectie>/; het JUnit-
# rapport en de debug-uitvoer (zonder logcat) in $REPORT/<flow>/. Een mislukte
# flow stopt het script niet: de rest draait door en het script faalt aan het
# eind.
run_flow() { # $1 = sectie, $2 = flow (zonder .yaml), rest = -e KEY=VALUE
  local section="$1" flow="$2"
  shift 2
  local shot_dir="$SHOTS/$section" out_dir="$REPORT/$flow"
  local n=1
  while [ -e "$out_dir" ]; do n=$((n + 1)); out_dir="$REPORT/$flow-$n"; done
  local raw_dir
  raw_dir="$RAW/$(basename "$out_dir")"
  mkdir -p "$shot_dir" "$out_dir" "$raw_dir"
  local status=0
  (
    cd "$shot_dir"
    maestro test --format junit --output "$out_dir/junit.xml" \
      --test-output-dir "$raw_dir" "$@" "$FLOWS/$flow.yaml"
  ) || status=$?
  # takeScreenshot schrijft in de werkmap of in de test-output-dir (verschilt
  # per Maestro-versie); verzamel ze allebei in de sectiemap.
  find "$raw_dir" -type f -name '*.png' -exec mv -n {} "$shot_dir/" \;
  local log
  while IFS= read -r -d '' log; do
    mv -f "$log" "$(mktemp "$LOGCAT/$flow.XXXXXX")"
  done < <(find "$raw_dir" -type f -name 'device-logcat*' -print0)
  cp -R "$raw_dir/." "$out_dir/"
  rm -rf "$raw_dir"
  if [ "$status" -eq 0 ]; then
    record "$section / $flow" "geslaagd"
  else
    record "$section / $flow" "**mislukt**"
    FAILED=1
    touch "$FAILED_MARK"
  fi
  return 0
}

# Controle in de shell (geen Maestro), met een regel in de samenvatting.
check() { # $1 = stap, rest = commando
  local name="$1"
  shift
  if "$@"; then
    record "$name" "geslaagd"
  else
    record "$name" "**mislukt**"
    FAILED=1
  fi
}

# shellcheck disable=SC2329 # aangeroepen via check()
app_alive() { adb shell pidof "$APP_ID" > /dev/null; }

# Zet de schermstand vast: 0 = staand, 1 = liggend.
rotate() {
  adb shell settings put system accelerometer_rotation 0
  adb shell settings put system user_rotation "$1"
  sleep 2
}

# Open een link zoals een mail-app dat doet: een VIEW-intent zonder pakket,
# zodat Android zelf de app kiest (geen keuzescherm = routing klopt). De
# uitvoer van `am start` bevat de URL en gaat daarom naar /dev/null.
open_link() { # $1 = url
  adb shell "am start -W -a android.intent.action.VIEW -d '$1'" > /dev/null
  sleep 3
}

# Log het testaccount in via de API (password grant) en zet ACCESS_TOKEN en
# REFRESH_TOKEN. Beide worden gemaskeerd voordat ze ergens gebruikt worden.
mint_session() {
  local body resp
  body="$(jq -n --arg e "$E2E_EMAIL" --arg p "$E2E_PASSWORD" '{email: $e, password: $p}')"
  if ! resp="$(curl -sS --fail-with-body -X POST \
    "$VITE_SUPABASE_URL/auth/v1/token?grant_type=password" \
    -H "apikey: $VITE_SUPABASE_ANON_KEY" \
    -H "Content-Type: application/json" \
    --data-binary @- <<< "$body" 2> /dev/null)"; then
    echo "::error::Inloggen van het testaccount via de API mislukte (controleer E2E_EMAIL/E2E_PASSWORD)."
    return 1
  fi
  ACCESS_TOKEN="$(jq -r '.access_token // empty' <<< "$resp")"
  REFRESH_TOKEN="$(jq -r '.refresh_token // empty' <<< "$resp")"
  USER_ID="$(jq -r '.user.id // empty' <<< "$resp")"
  if [ -z "$ACCESS_TOKEN" ] || [ -z "$REFRESH_TOKEN" ]; then
    echo "::error::De API gaf geen sessie voor het testaccount."
    return 1
  fi
  echo "::add-mask::$ACCESS_TOKEN"
  echo "::add-mask::$REFRESH_TOKEN"
  add_secret access-token "$ACCESS_TOKEN"
  add_secret refresh-token "$REFRESH_TOKEN"
}

# Een deep link met een vers, echt tokenpaar van het testaccount.
open_session_link() { # $1 = type (recovery of signup)
  mint_session || return 1
  open_link "com.lijstjes.app://#access_token=$ACCESS_TOKEN&refresh_token=$REFRESH_TOKEN&expires_in=3600&token_type=bearer&type=$1"
}

# Zet een lijst met 25 regels klaar via de REST-API (sneller en stabieler dan
# typen; §4 test de weergave, niet het toevoegen). "Regel 25" staat onderaan.
seed_long_list() { # $1 = titel
  mint_session || return 1
  local list_body list_id items_body
  list_body="$(jq -n --arg o "$USER_ID" --arg t "$1" '{owner_id: $o, title: $t, position: -1}')"
  list_id="$(curl -sS --fail -X POST "$VITE_SUPABASE_URL/rest/v1/lists" \
    -H "apikey: $VITE_SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    -H "Prefer: return=representation" \
    --data-binary @- <<< "$list_body" | jq -r '.[0].id // empty')"
  [ -n "$list_id" ] || return 1
  items_body="$(jq -n --arg l "$list_id" '[range(1; 26) | {list_id: $l, text: "Regel \(.)", position: .}]')"
  curl -sS --fail -o /dev/null -X POST "$VITE_SUPABASE_URL/rest/v1/list_items" \
    -H "apikey: $VITE_SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $ACCESS_TOKEN" \
    -H "Content-Type: application/json" \
    --data-binary @- <<< "$items_body"
}

# Verwijder lijsten van het testaccount via de REST-API (RLS beperkt dit tot
# zijn eigen lijsten). $1 = PostgREST-filter op de titel.
delete_lists() {
  delete_rows lists "$1"
}

# Idem voor takenlijsten (tabel todo_lists; hun taken verdwijnen mee).
# shellcheck disable=SC2329 # aangeroepen via finish() (EXIT-trap)
delete_todo_lists() {
  delete_rows todo_lists "$1"
}

delete_rows() { # $1 = tabel, $2 = PostgREST-filter op de titel
  mint_session || return 1
  curl -sS --fail -o /dev/null -X DELETE \
    "$VITE_SUPABASE_URL/rest/v1/$1?title=$2" \
    -H "apikey: $VITE_SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $ACCESS_TOKEN"
}

urlencode() { jq -rn --arg v "$1" '$v | @uri'; }

# --- Slepen -------------------------------------------------------------------
# Een lijstkaart is één knop in de toegankelijkheidsboom (role="button"): het
# handvat erin is geen eigen element, dus Maestro kan er niet op mikken. Tussen
# twee flows (Maestro draait dan niet) lezen we de plek van de kaart uit de
# UI-boom en slepen we met `adb shell input swipe`. Maestro controleert daarna
# de volgorde en maakt de screenshots. De boom blijft in deze shell.

# Grenzen "x1 y1 x2 y2" (schermpixels) van het n-de element (vanaf 0) met dit
# label: eerst via uiautomator, anders via Maestro's eigen boom.
# Een waarschuwing gaat naar stderr: stdout vangt de aanroeper op.
node_bounds() { # $1 = label, $2 = index
  local _ xml hit
  for _ in 1 2 3; do
    hit=""
    if adb shell uiautomator dump /sdcard/e2e-boom.xml > /dev/null 2>&1; then
      xml="$(adb exec-out cat /sdcard/e2e-boom.xml)"
      adb shell rm -f /sdcard/e2e-boom.xml
      hit="$(grep -oE "(text|content-desc)=\"$1\"[^>]*bounds=\"[^\"]*\"" <<< "$xml" | sed -n "$(($2 + 1))p")"
      hit="${hit##*bounds=}"
    fi
    if [ -z "$hit" ]; then
      hit="$(maestro hierarchy 2> /dev/null | sed -n '/^{/,$p' | jq -r --arg l "$1" --argjson n "$2" \
        '[.. | objects | select(.attributes? != null)
          | select((.attributes.text // "") == $l or (.attributes.accessibilityText // "") == $l)
          | .attributes.bounds] | .[$n] // empty' 2> /dev/null)"
    fi
    if [ -n "$hit" ]; then
      grep -oE '[0-9]+' <<< "$hit" | head -4 | tr '\n' ' '
      return 0
    fi
    sleep 2
  done
  echo "::warning::Element \"$1\" (nr. $2) niet gevonden in de UI-boom." >&2
  return 1
}

# Helderheid (0-255) van de pagina-achtergrond: de pixel 4 px van de linkerrand, op
# halve hoogte (de marge naast de inhoud). Maestro en de UI-boom geven het thema
# niet door: aria-checked op de opties staat daar als checkable=false. De
# screencap blijft in een tijdelijk bestand (het menu toont het e-mailadres) en
# wordt gewist. De kop is 12 of 16 bytes (breedte, hoogte, formaat[, kleurruimte]).
# shellcheck disable=SC2329 # alleen bereikbaar via theme_is, dat via check() draait
bg_luma() {
  local f w h size hdr off r g b
  f="$(mktemp)"
  if ! adb exec-out screencap > "$f"; then
    rm -f "$f"
    return 1
  fi
  w="$(od -An -tu4 -j0 -N4 "$f" | tr -d ' ')"
  h="$(od -An -tu4 -j4 -N4 "$f" | tr -d ' ')"
  size="$(stat -c %s "$f")"
  hdr=$((size - w * h * 4))
  off=$((hdr + ((h / 2) * w + 4) * 4))
  read -r r g b < <(od -An -tu1 -j"$off" -N3 "$f")
  rm -f "$f"
  echo $(((r * 299 + g * 587 + b * 114) / 1000))
}

# Is de pagina donker (papier #1b1815, helderheid ~25) of licht (#f7f1e8, ~241)?
# shellcheck disable=SC2329 # aangeroepen via check()
theme_is() { # $1 = dark of light
  local l
  sleep 2
  l="$(bg_luma)" || return 1
  echo "Achtergrond links op halve hoogte: helderheid $l (verwacht $1)" >&2
  if [ "$1" = dark ]; then [ "$l" -lt 90 ]; else [ "$l" -gt 170 ]; fi
}

# Tijdelijke diagnose (LST-0063): wat staat er op het scherm na een flow? Alleen
# tekst en content-desc uit de UI-boom, e-mailadressen en token-achtige strings
# gemaskeerd; geen screenshot en geen ruwe dump. Mislukt nooit zelf.
redact() { sed -E 's/[[:alnum:]._%+-]+@[[:alnum:].-]+/<e-mail>/g; s/[A-Za-z0-9_+\/=.-]{32,}/<token>/g'; }

diag_screen() { # $1 = label
  echo "::group::Diagnose scherm: $1"
  echo "Voorgrond:"
  { adb shell dumpsys window | grep -m1 mCurrentFocus; } 2>&1 | redact || true
  echo "UI-tekst:"
  if adb shell uiautomator dump /sdcard/e2e-diag.xml > /dev/null 2>&1; then
    { adb exec-out cat /sdcard/e2e-diag.xml | grep -oE '(text|content-desc)="[^"]+"' | head -60; } 2>&1 | redact || true
    adb shell rm -f /sdcard/e2e-diag.xml || true
  else
    echo "(uiautomator dump mislukt)"
  fi
  echo "Logcat (Capacitor/Console, chromium; warn en error):"
  { adb logcat -d -v brief '*:W' | grep -iE 'capacitor|chromium|console' | tail -n 40; } 2>&1 | redact || true
  echo "::endgroup::"
}

# CSS-pixels naar schermpixels.
px() { echo $(($1 * DENSITY / 160)); }

# Sleep met één vinger, in 2 seconden, zoals een mens (meer dan 4 px beweging
# start de sleep, §8.15).
drag() { # x1 y1 x2 y2
  adb shell input swipe "$1" "$2" "$3" "$4" 2000
  sleep 2
}

# Sleep lijstkaart $1 aan zijn handvat naar het midden van kaart $2. Het
# handvat zit linksboven in de kaart (ListCard.vue): rand 1 + padding 21 + half
# handvat 11 = 33 CSS-px vanaf links, en het midden van de titelregel (28 px
# hoog) op 1 + 21 + 14 = 36 CSS-px vanaf boven.
drag_list() { # $1 = titel die versleept wordt, $2 = titel van het doel
  local b from to
  b="$(node_bounds "Lijstje $1 openen" 0)" || return 1
  read -r -a from <<< "$b"
  b="$(node_bounds "Lijstje $2 openen" 0)" || return 1
  read -r -a to <<< "$b"
  drag $((from[0] + $(px 33))) $((from[1] + $(px 36))) \
    $((from[0] + $(px 33))) $(((to[1] + to[3]) / 2))
}

# Sleep item-handvat nr. $1 naar de hoogte van handvat nr. $2 (vanaf 0, van
# boven). In een item is het handvat wel een eigen element. $3 = label van het
# handvat (standaard dat van een item; een taak heeft een eigen label).
drag_item() { # $1 = index die versleept wordt, $2 = index van het doel, $3 = label
  local b from to label="${3:-Sleep item om te verplaatsen}"
  b="$(node_bounds "$label" "$1")" || return 1
  read -r -a from <<< "$b"
  b="$(node_bounds "$label" "$2")" || return 1
  read -r -a to <<< "$b"
  drag $(((from[0] + from[2]) / 2)) $(((from[1] + from[3]) / 2)) \
    $(((from[0] + from[2]) / 2)) $(((to[1] + to[3]) / 2))
}

# Opruimen, ook na een fout: de lijsten van déze run (de workflow draait één
# run tegelijk, concurrency-groep `android-e2e`), plus `E2E `-lijsten ouder dan
# een dag die een afgebroken run liet staan. En geen enkel geheim in de
# uitvoer die als artifact wordt bewaard. Elke treffer komt met pad en soort in
# de log (nooit de waarde); daarna worden rapport en screenshots helemaal gewist
# en faalt de stap. Een screenshot is gecomprimeerd: daarin vindt grep een
# getoond geheim niet, dus een screenshot van hetzelfde moment mag niet blijven.
# shellcheck disable=SC2329 # aangeroepen via de EXIT-trap
finish() {
  local code=$?
  if [ "$HAS_LOGIN" = true ]; then
    delete_lists "like.$(urlencode "$RUN_TAG")*" || echo "::warning::Opruimen van de E2E-lijsten van deze run mislukte."
    delete_todo_lists "like.$(urlencode "$RUN_TAG")*" || echo "::warning::Opruimen van de E2E-takenlijsten van deze run mislukte."
    delete_lists "like.$(urlencode 'E2E ')*&created_at=lt.$(date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ)" ||
      echo "::warning::Opruimen van oude E2E-lijsten mislukte."
    delete_todo_lists "like.$(urlencode 'E2E ')*&created_at=lt.$(date -u -d '1 day ago' +%Y-%m-%dT%H:%M:%SZ)" ||
      echo "::warning::Opruimen van oude E2E-takenlijsten mislukte."
  fi
  local i file tags leaked=false
  for i in "${!SECRETS[@]}"; do
    [ -n "${SECRETS[$i]}" ] || continue
    # Alleen de logtag ("D Capacitor/Console:"), nooit de regel zelf.
    tags="$(cat "$LOGCAT"/* 2> /dev/null | grep -F -- "${SECRETS[$i]}" |
      grep -oE ' [VDIWEF] [^: ]{1,60}: ' | sort -u | tr -s ' \n' ' ')" || true
    if [ -n "$tags" ]; then
      echo "::notice::${SECRET_KINDS[$i]} stond in de logcat (niet bewaard) onder:$tags"
    fi
  done
  rm -rf "$LOGCAT" "$RAW"
  for i in "${!SECRETS[@]}"; do
    [ -n "${SECRETS[$i]}" ] || continue
    while IFS= read -r -d '' file; do
      echo "::error::${SECRET_KINDS[$i]} stond in ${file#"$OUT"/}."
      leaked=true
    done < <(grep -rlZF -- "${SECRETS[$i]}" "$OUT" 2> /dev/null)
  done
  if [ "$leaked" = true ]; then
    echo "::error::Rapport en screenshots zijn gewist (zie de regels hierboven)."
    rm -rf "$REPORT" "$SHOTS"
    code=1
  fi
  exit "$code"
}
trap finish EXIT

# --- Voorbereiding (device-tests.md §0) -----------------------------------

summary "### Device-tests op de emulator"
summary ""
summary "| Stap | Resultaat |"
summary "| --- | --- |"

adb install -r "$APK" > /dev/null
# LST-0155: reageert de app traag op een tik, dan kan Android die als lang
# indrukken zien (grens: 400 ms): tekst geselecteerd, geen klik. Dit is een
# grens, geen wachttijd; geen flow drukt met opzet lang in. Zet hem vóór de
# eerste start van de app: een draaiende app neemt hem niet over. De controle
# toont alleen dat de waarde is opgeslagen, niet dat de app hem volgt.
adb shell settings put secure long_press_timeout 10000
PRESS_LIMIT="$(adb shell settings get secure long_press_timeout)"
if [ "$PRESS_LIMIT" != 10000 ]; then
  echo "::error::De grens voor lang indrukken is '$PRESS_LIMIT' in plaats van 10000 (LST-0155)."
  exit 1
fi
# Dichtheid voor px(): "Physical density: 420" (en eventueel een override).
DENSITY="$(adb shell wm density | grep -oE '[0-9]+' | tail -n 1)"
DENSITY="${DENSITY:-420}"
# Notch (hoge camera-uitsnede) en gebarennavigatie, zoals op een moderne telefoon.
adb shell cmd overlay enable com.android.internal.display.cutout.emulation.tall
adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural
sleep 3
adb shell cmd overlay list | grep -E 'cutout|navbar' || true
# Een screencap tekent de geëmuleerde uitsnede niet zwart; de insets wel (hogere
# statusbalk staand, een strook links in liggend). Log de uitsnede als bewijs.
grep -i -m 3 cutout <<< "$(adb shell dumpsys window displays)" || true
mkdir -p "$SHOTS/00-apparaat"
adb shell input keyevent KEYCODE_HOME
sleep 2
adb exec-out screencap -p > "$SHOTS/00-apparaat/01-notch-en-gebarenbalk.png"
record "00-apparaat / APK, notch en gebarennavigatie" "geslaagd"

# --- Zonder login --------------------------------------------------------------

rotate 0
run_flow 04-notch layout-logged-out -e ORIENT=staand
rotate 1
run_flow 04-notch layout-logged-out -e ORIENT=liggend
rotate 0

run_flow 03-navigatie back-logged-out
check "03-navigatie / geval 5: app draait nog na terug op inlogscherm" app_alive

# --- Deep link met een nep-token: alleen routing, geen crash, geen ruwe fout ---

if [ "$HAS_SUPABASE" = true ]; then
  fake="com.lijstjes.app://#access_token=nep-token-e2e&refresh_token=nep-refresh-e2e&expires_in=3600&token_type=bearer&type=recovery"
  adb shell am force-stop "$APP_ID"
  open_link "$fake"
  run_flow 02-deeplink deeplink-fake -e SHOT=nep-koude-start
  open_link "$fake"
  run_flow 02-deeplink deeplink-fake -e SHOT=nep-draaiende-app
else
  skip "02-deeplink / nep-token" "Supabase-secrets ontbreken (APK zonder Supabase)"
fi

# --- Met het testaccount -------------------------------------------------------

if [ "$HAS_LOGIN" = true ]; then
  # Herstel-link met echte tokens: koude start en draaiende app.
  adb shell am force-stop "$APP_ID"
  if open_session_link recovery; then
    run_flow 02-deeplink deeplink-reset -e SHOT=herstel-koude-start
  else
    record "02-deeplink / herstel-link koude start" "**mislukt** (geen sessie)"
    FAILED=1
  fi
  if open_session_link recovery; then
    run_flow 02-deeplink deeplink-reset -e SHOT=herstel-draaiende-app
  else
    record "02-deeplink / herstel-link draaiende app" "**mislukt** (geen sessie)"
    FAILED=1
  fi

  # Bevestigingslink: groene melding onder de notch. Hiermee is de app ook
  # ingelogd voor de flows hierna (het wachtwoord wordt nooit getypt).
  # De melding staat er 5 seconden: start de flow eerst (Maestro heeft enkele
  # seconden nodig om op te starten) en open de link daarna.
  adb shell am force-stop "$APP_ID"
  run_flow 02-deeplink deeplink-verified &
  verified_pid=$!
  sleep 12
  if open_session_link signup; then
    wait "$verified_pid" || true

    run_flow 03-navigatie navigation-back -e "LIST=$LIST_MAIN"
    check "03-navigatie / geval 5: app draait nog na terug op overzicht" app_alive
    run_flow 03-navigatie navigation-resume -e "LIST=$LIST_MAIN"
    # "Lijst verwijderd op een ander apparaat": via de API, dan koud starten.
    if delete_lists "eq.$(urlencode "$LIST_MAIN")"; then
      run_flow 03-navigatie navigation-deleted -e "LIST=$LIST_MAIN"
    else
      record "03-navigatie / lijst elders verwijderd" "**mislukt** (API)"
      FAILED=1
    fi

    # Overzicht: B staat boven A; sleep B onder A. In lijst A staan daarna
    # Drie, Twee, Een; sleep Een (nr. 2) boven Drie (nr. 0).
    run_flow 03-sync-slepen sync-overview -e "LIST_A=$LIST_A" -e "LIST_B=$LIST_B"
    sleep 3
    if drag_list "$LIST_B" "$LIST_A"; then
      run_flow 03-sync-slepen drag-lists -e "LIST_A=$LIST_A" -e "LIST_B=$LIST_B"
    else
      record "03-sync-slepen / lijst slepen" "**mislukt** (kaart niet gevonden)"
      FAILED=1
    fi
    run_flow 03-sync-slepen sync-list -e "LIST_A=$LIST_A"
    sleep 3
    if drag_item 2 0; then
      run_flow 03-sync-slepen drag-items
    else
      record "03-sync-slepen / item slepen" "**mislukt** (handvat niet gevonden)"
      FAILED=1
    fi

    # Taken (§5): takenlijst maken, taken toevoegen, afvinken, verwijderen en een
    # dag verder; dan Drie (nr. 2) boven Een (nr. 0) slepen; dan het Overzicht.
    run_flow 05-taken tasks-basic -e "TASK_LIST=$TASK_LIST"
    sleep 3
    if drag_item 2 0 "Sleep taak om te verplaatsen"; then
      run_flow 05-taken tasks-drag -e "TASK_LIST=$TASK_LIST"
      run_flow 05-taken tasks-calendar -e "TASK_LIST=$TASK_LIST"
    else
      record "05-taken / taak slepen" "**mislukt** (handvat niet gevonden)"
      FAILED=1
    fi

    if ! seed_long_list "$LIST_LONG"; then
      record "04-notch / lange lijst klaarzetten" "**mislukt** (API)"
      FAILED=1
    fi
    # De lijst staat alleen op de server; een koude start doet een volledige
    # sync (een draaiende app haalt hem pas na 30 s of een swipe binnen).
    adb shell am force-stop "$APP_ID"
    rotate 0
    run_flow 04-notch layout-logged-in -e ORIENT=staand -e "LIST=$LIST_LONG"
    rotate 1
    run_flow 04-notch layout-logged-in -e ORIENT=liggend -e "LIST=$LIST_LONG"
    rotate 0

    # Weergave (§6) staat na de notch-flows en vóór forgot-open (dat uitlogt): de
    # voorkeur Donker blijft op het toestel staan als de flow halverwege mislukt,
    # en daarna loopt geen flow die op licht rekent. De flow zet zelf terug naar Systeem.
    run_flow 06-weergave theme-dark
    check "06-weergave / pagina is donker na kiezen" theme_is dark
    run_flow 06-weergave theme-dark-view -e "TASK_LIST=$TASK_LIST"
    diag_screen "na koude start met Donker"
    check "06-weergave / pagina is donker na koude start" theme_is dark
    run_flow 06-weergave theme-dark-reset
    diag_screen "na terug naar Systeem"
    check "06-weergave / pagina is weer licht bij Systeem" theme_is light

    if [ "${RESET_MAIL:-false}" = "true" ]; then
      run_flow 02-deeplink forgot-open
      # Het adres via adb, niet via Maestro: dan staat het niet in het rapport.
      adb shell "input text '$E2E_EMAIL'"
      run_flow 02-deeplink forgot-check
    else
      skip "02-deeplink / herstelmail aanvragen" "alleen bij een handmatige run met reset_mail"
    fi
  else
    wait "$verified_pid" || true
    record "02-deeplink / bevestigingslink" "**mislukt** (geen sessie)"
    skip "03-navigatie, 03-sync-slepen, 04-notch ingelogd" "inloggen van het testaccount mislukte"
    FAILED=1
  fi
else
  if [ "$HAS_SUPABASE" = true ]; then
    reason="secrets E2E_EMAIL/E2E_PASSWORD ontbreken"
  else
    reason="Supabase-secrets ontbreken"
  fi
  skip "02-deeplink / herstel- en bevestigingslink (echte tokens)" "$reason"
  skip "03-navigatie / terugknop ingelogd, hervatten, lijst elders verwijderd" "$reason"
  skip "03-sync-slepen / swipe, pill, slepen" "$reason"
  skip "04-notch / ingelogd (lange lijst, overzicht, indicator)" "$reason"
  skip "02-deeplink / herstelmail aanvragen" "$reason"
fi

summary ""
summary "Screenshots: artifact \`e2e-screenshots\` (één map per sectie); rapport: \`e2e-report\`."

if [ -e "$FAILED_MARK" ]; then FAILED=1; fi
rm -f "$FAILED_MARK"
exit "$FAILED"
