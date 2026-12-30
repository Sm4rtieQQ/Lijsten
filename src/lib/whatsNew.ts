/**
 * "Wat is er nieuw" (LST-0082, §8.21): de korte regels per release uit
 * `CHANGELOG.md`. Pure functies zonder DOM- of app-imports: `vite.config.ts`
 * leest hiermee de changelog tijdens de build, zodat alleen de regels van één
 * release in de app komen.
 */

/** Eén regel: de vette eerste woorden en de zin erachter, als platte tekst. */
export interface WhatsNewLine {
  lead: string;
  text: string;
}

export interface WhatsNewRelease {
  version: string;
  lines: WhatsNewLine[];
}

/** Wat de build in de app zet. */
export interface WhatsNewData {
  /** De draaiende versie (`package.json`). */
  version: string;
  /** De nieuwste release tot en met `version` die regels heeft. */
  release: WhatsNewRelease | null;
}

/** De laatste release zonder blok; vanaf de volgende is het verplicht. */
const LAST_VERSION_WITHOUT_BLOCK = "1.6.0";
const MIN_LINES = 3;
const MAX_LINES = 5;

const RELEASE_HEADING = /^## \[(\d+\.\d+\.\d+)\]/;
const BLOCK_HEADING = /^### In het kort\s*$/;

/**
 * Vergelijkt twee versies als getallen (1.10.0 is nieuwer dan 1.9.0): negatief,
 * 0 of positief. `null` als een van beide geen `x.y.z` is.
 */
export function compareVersions(a: string, b: string): number | null {
  const pattern = /^\d+\.\d+\.\d+$/;
  if (!pattern.test(a) || !pattern.test(b)) return null;
  const right = b.split(".").map(Number);
  for (const [index, part] of a.split(".").map(Number).entries()) {
    const difference = part - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** `a` is een nieuwere versie dan `b`; `false` als een van beide onleesbaar is. */
export function isNewerVersion(a: string, b: string): boolean {
  return (compareVersions(a, b) ?? 0) > 0;
}

/**
 * De regels van het blok `### In het kort` per release, zoals ze er staan.
 * `null` = de release heeft geen blok. Een kop zonder versienummer
 * (`## [Nog niet uitgebracht]`) telt niet mee.
 */
function readBlocks(changelog: string): Map<string, string[] | null> {
  const blocks = new Map<string, string[] | null>();
  let version: string | null = null;
  let block: string[] | null = null;
  for (const line of changelog.split(/\r?\n/)) {
    if (/^#{1,2} /.test(line)) {
      version = RELEASE_HEADING.exec(line)?.[1] ?? null;
      block = null;
      if (version) blocks.set(version, null);
    } else if (line.startsWith("### ")) {
      // Een tweede blok in dezelfde release vult het eerste aan: niets valt weg.
      block =
        version && BLOCK_HEADING.test(line)
          ? (blocks.get(version) ?? [])
          : null;
      if (version && block) blocks.set(version, block);
    } else if (block && line.trim()) {
      block.push(line);
    }
  }
  return blocks;
}

/** Een regel van de lijst (`- **Kop.** Zin.`) zonder opmaak. */
function parseLine(raw: string): WhatsNewLine {
  const plain = raw.replaceAll("`", "");
  const match = /^\*\*(.+?)\*\*\s*(.*)$/.exec(plain);
  return { lead: match?.[1] ?? "", text: match?.[2] ?? plain };
}

/**
 * De eerste regel van een blok die niet in de lijst past en dus niet in de
 * popup zou komen: losse tekst, een ander lijstteken of een lijst in een lijst.
 */
function findStrayLine(block: string[]): string | undefined {
  return block.find((line, index) =>
    /^\s/.test(line)
      ? index === 0 || /^\s+[-*+] /.test(line)
      : !line.startsWith("- "),
  );
}

/** De lijst van een blok; een regel mag over ingesprongen regels doorlopen. */
function parseLines(block: string[]): WhatsNewLine[] {
  const items: string[] = [];
  for (const line of block) {
    if (line.startsWith("- ")) items.push(line.slice(2).trim());
    else if (/^\s/.test(line) && items.length) {
      items.push(`${items.pop() ?? ""} ${line.trim()}`);
    }
  }
  return items.map(parseLine);
}

/** De versie en de nieuwste release met regels, voor in de app. */
export function buildWhatsNew(
  changelog: string,
  version: string,
): WhatsNewData {
  let release: WhatsNewRelease | null = null;
  for (const [candidate, block] of readBlocks(changelog)) {
    if (isNewerVersion(candidate, version)) continue;
    if (release && !isNewerVersion(candidate, release.version)) continue;
    const lines = parseLines(block ?? []);
    if (lines.length) release = { version: candidate, lines };
  }
  return { version, release };
}

/**
 * De regel per release (AGENTS.md §10.2): drie tot vijf korte regels met vette
 * eerste woorden, of `Geen`. Geeft wat er mis is, of `null` als het klopt.
 * Geldt pas na 1.6.0; oudere releases hebben geen blok.
 */
export function findWhatsNewProblem(
  changelog: string,
  version: string,
): string | null {
  if (!isNewerVersion(version, LAST_VERSION_WITHOUT_BLOCK)) return null;
  const blocks = readBlocks(changelog);
  if (!blocks.has(version)) {
    return `CHANGELOG.md heeft geen kop "## [${version}]".`;
  }
  const block = blocks.get(version);
  if (!block) {
    return `Release ${version} heeft geen blok "### In het kort" in CHANGELOG.md.`;
  }
  if (block.length === 1 && block[0]?.trim() === "Geen") return null;
  const stray = findStrayLine(block);
  if (stray !== undefined) {
    return `"In het kort" van ${version} heeft een regel die niet in de popup komt: "${stray.trim()}". Begin elke regel met "- " en laat een lange regel inspringen.`;
  }
  const lines = parseLines(block);
  if (lines.length < MIN_LINES || lines.length > MAX_LINES) {
    return `"In het kort" van ${version} heeft ${lines.length} regels: schrijf er ${MIN_LINES} tot ${MAX_LINES}, of "Geen".`;
  }
  if (lines.some((line) => !line.lead || !line.text)) {
    return `Elke regel van "In het kort" van ${version} heeft de vorm "- **Eerste woorden.** Eén zin."`;
  }
  return null;
}
