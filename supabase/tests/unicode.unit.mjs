import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { validateNickname } from "../../shared/leaderboard-rules.js";
import { NICKNAME_UNICODE_VERSION, isForbiddenNicknamePoint, isVisibleNicknamePoint, isNicknameWhitespace, trimNickname } from "../../shared/leaderboard-unicode.js";

const sql = readFileSync(new URL("../migrations/20261124000100_leaderboard_v1.sql", import.meta.url), "utf8");
const parse = name => [...sql.match(new RegExp(`${name} constant int4multirange := '([^']+)'`))[1].matchAll(/\[(\d+),(\d+)\)/g)].map(match => [Number(match[1]), Number(match[2])]);
const forbidden = parse("forbidden"), printable = parse("printable"), whitespace = parse("whitespace");
const contains = (ranges, n) => ranges.some(([low, high]) => low <= n && n < high);
const cursor = ranges => {
  let index = 0;
  return n => { while (index < ranges.length && n >= ranges[index][1]) index++; return index < ranges.length && n >= ranges[index][0]; };
};

test("SQL and pinned nickname classification agree across all code points", () => {
  assert.equal(NICKNAME_UNICODE_VERSION, "17.0");
  const prohibited = cursor(forbidden), visible = cursor(printable), spaces = cursor(whitespace);
  for (let code = 0; code < 0x110000; code++) {
    assert.equal(isForbiddenNicknamePoint(code), prohibited(code), `forbidden U+${code.toString(16)}`);
    assert.equal(isVisibleNicknamePoint(code), visible(code), `visible U+${code.toString(16)}`);
    assert.equal(isNicknameWhitespace(code), spaces(code), `trim U+${code.toString(16)}`);
  }
});

test("canonical payload fixtures match SQL's range/length predicates", () => {
  // A runtime's property tables must not participate in the production validator.
  const originalTest = RegExp.prototype.test;
  RegExp.prototype.test = function (value) {
    if (this.source.includes("\\p{") || this.source.includes("\\P{")) throw new Error("Runtime-dependent Unicode property used");
    return originalTest.call(this, value);
  };
  try {
    for (const raw of ["青蛇", " e\u0301 ", "🐍".repeat(12), "🐍".repeat(13), "👨‍👩‍👧‍👦", "<img>", " ", "\u200d", "\u0301", "a\n蛇", "\ud800", "a\u202eb", "\u00ad", "\u088f", "\u088f".repeat(12), "\u088f".repeat(13), "\u{1fae9}", "\u1c89", "\u0378", "\u{10ffff}", "\u0085a", "\ufeff青蛇\u3000"]) {
      const result = validateNickname(raw);
      const points = [...result.nickname].map(c => c.codePointAt(0));
      const valid = points.length >= 1 && points.length <= 12 && !points.some(p => contains(forbidden, p)) && points.some(p => contains(printable, p)) && !contains(whitespace, points[0]) && !contains(whitespace, points.at(-1));
      assert.equal(valid, result.valid, JSON.stringify(raw));
    }
    // Fixed expected regressions, independent of the SQL parser and runtime regexes.
    for (const nickname of ["\u088f", "\u{1fae9}", "\u1c89"]) assert.equal(validateNickname(nickname).valid, true);
    for (const nickname of ["\u088f".repeat(13), "\u0378", "\u{10ffff}", "\u0085a"]) assert.equal(validateNickname(nickname).valid, false);
    assert.equal(validateNickname(" e\u0301 ").nickname, "é");
    assert.equal(validateNickname("\u1100\u1161").nickname, "가");
    for (const [low, high] of whitespace) for (let code = low; code < high; code++) {
      const space = String.fromCodePoint(code);
      assert.equal(trimNickname(`${space}青蛇${space}`), "青蛇");
      assert.equal(trimNickname(`青${space}蛇`), `青${space}蛇`);
    }
  } finally {
    RegExp.prototype.test = originalTest;
  }
});
