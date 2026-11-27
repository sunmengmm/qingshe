// Unicode 15.1 NFC, matching PostgreSQL 17. No runtime Unicode tables.
// Algorithm: UAX #15 canonical decomposition, ordering, then composition.
import { NFC_CCC, NFC_DECOMPOSITION, NFC_COMPOSITION } from "./leaderboard-nfc-data.js";

/** @param {number} a @param {number} b */
function compose(a, b) {
  // Hangul L + V -> LV; LV + T -> LVT (UAX #15 section 8).
  if (a >= 0x1100 && a < 0x1113 && b >= 0x1161 && b < 0x1176) {
    return 0xac00 + ((a - 0x1100) * 21 + b - 0x1161) * 28;
  }
  if (a >= 0xac00 && a < 0xd7a4 && (a - 0xac00) % 28 === 0 && b > 0x11a7 && b < 0x11c3) {
    return a + b - 0x11a7;
  }
  return NFC_COMPOSITION.get(a * 0x110000 + b);
}

/** @param {string} value */
export function normalizeNicknameNFC(value) {
  /** @type {number[]} */
  const decomposed = [];
  /** @param {number} point */
  const append = point => {
    if (point >= 0xac00 && point < 0xd7a4) {
      const s = point - 0xac00;
      append(0x1100 + Math.floor(s / 588));
      append(0x1161 + Math.floor((s % 588) / 28));
      if (s % 28) append(0x11a7 + s % 28);
      return;
    }
    const mapping = NFC_DECOMPOSITION.get(point);
    if (mapping) { mapping.forEach(append); return; }
    const ccc = NFC_CCC.get(point) || 0;
    let index = decomposed.length;
    decomposed.push(point);
    // Stable canonical order, stopping at a starter or an equal/lower class.
    if (ccc) while (index > 0 && (NFC_CCC.get(decomposed[index - 1]) || 0) > ccc) {
      decomposed[index] = decomposed[index - 1]; index--;
    }
    decomposed[index] = point;
  };
  for (const character of value) append(/** @type {number} */ (character.codePointAt(0)));
  /** @type {number[]} */
  const result = [];
  let starter = -1, previousClass = 0;
  for (const point of decomposed) {
    const ccc = NFC_CCC.get(point) || 0;
    const combined = starter >= 0 && (previousClass === 0 || previousClass < ccc)
      ? compose(result[starter], point) : undefined;
    if (combined !== undefined) result[starter] = combined;
    else {
      if (ccc === 0) starter = result.length;
      result.push(point);
      previousClass = ccc;
    }
  }
  return result.map(point => String.fromCodePoint(point)).join("");
}
