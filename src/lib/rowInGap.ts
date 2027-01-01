/** Een rij met zijn plek op het scherm. */
export interface RowBox {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Welke rij is het doel als de vinger tussen twee rijen hangt (LST-0153)?
 * `rows` staat in de getoonde volgorde en mag een raster van kaarten zijn.
 *
 * Van de twee buren wint die waarvan de lijn in het gat hoort: naar beneden
 * slepen landt ná de rij erboven, naar boven (of uit een ander blok) vóór de
 * rij eronder. Zo springt de lijn niet tussen een rij en het gat ernaast.
 * Naast de gesleepte rij is het antwoord die rij zelf: zijn eigen plek.
 *
 * `null` boven de eerste en onder de laatste rij.
 */
export function rowInGap(
  rows: readonly RowBox[],
  fromId: string,
  x: number,
  y: number,
): string | null {
  const aside = (row: RowBox) => Math.max(row.left - x, 0, x - row.right);
  const away = (row: RowBox) => Math.max(row.top - y, 0, y - row.bottom);
  /** De dichtstbijzijnde rij: eerst opzij (de kolom), dan in hoogte. */
  const nearest = (candidates: RowBox[]): RowBox | undefined =>
    candidates.sort((a, b) => aside(a) - aside(b) || away(a) - away(b))[0];

  const level = rows.filter((row) => away(row) === 0);
  if (level.length) {
    const before = nearest(level.filter((row) => row.left <= x));
    const after = nearest(level.filter((row) => row.right >= x));
    return pick(before ?? after, after ?? before);
  }
  return pick(
    nearest(rows.filter((row) => row.bottom < y)),
    nearest(rows.filter((row) => row.top > y)),
  );

  function pick(before?: RowBox, after?: RowBox): string | null {
    if (!before || !after) return null;
    const from = rows.findIndex((row) => row.id === fromId);
    return from >= 0 && from <= rows.indexOf(before) ? before.id : after.id;
  }
}
