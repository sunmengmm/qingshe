export const RULESET = "classic-20-v1";
export const MAX_SCORE = 20 * 20 - 3;
export const MAX_NICKNAME_LENGTH = 12;

export function isValidScore(score) {
  return Number.isSafeInteger(score) && score >= 0 && score <= MAX_SCORE;
}

export function validateNickname(input) {
  const nickname = typeof input === "string" ? trimNickname(normalizeNicknameNFC(input)) : "";
  const points = [...nickname].map(character => character.codePointAt(0));
  const length = points.length;
  if (length < 1 || length > MAX_NICKNAME_LENGTH) {
    return { valid: false, nickname, length, error: "请输入 1–12 个字符的昵称。" };
  }
  // Use the same fixed character policy as SQL, independent of browser/V8 versions.
  // Keep emoji joiners, but reject invisible-only names, controls and lone surrogates.
  if (points.some(isForbiddenNicknamePoint) || !points.some(isVisibleNicknamePoint)) {
    return { valid: false, nickname, length, error: "昵称需要可见字符，请移除控制字符。" };
  }
  return { valid: true, nickname, length, error: "" };
}
import { isForbiddenNicknamePoint, isVisibleNicknamePoint, trimNickname } from "./leaderboard-unicode.js";
import { normalizeNicknameNFC } from "./leaderboard-nfc.js";

