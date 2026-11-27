import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { normalizeNicknameNFC } from "../../shared/leaderboard-nfc.js";
import { NFC_CORPUS_GZIP_BASE64 } from "../unicode/nfc-corpus.js";
import { validateNickname } from "../../shared/leaderboard-rules.js";

const corpus = new TextDecoder().decode(gunzipSync(Uint8Array.from(atob(NFC_CORPUS_GZIP_BASE64), c => c.charCodeAt(0))));
const fromHex = value => String.fromCodePoint(...value.split(" ").map(s => parseInt(s, 16)));
const corpusRows = corpus.split("\n").map(line => line.split(";"));

test("NFC matches all 19074 official Unicode 15.1 conformance rows", () => {
  assert.equal(corpusRows.length, 19074);
  for (const [index, row] of corpusRows.entries()) {
    const [, a, b, c, d, e] = row;
    for (const [input, expected] of [[a, b], [b, b], [c, b], [d, d], [e, d]]) {
      assert.equal(normalizeNicknameNFC(fromHex(input)), fromHex(expected), `NFC corpus row ${index}`);
    }
  }
});

test("NFC preserves every scalar not listed in corpus Part1", () => {
  const listed = new Set(corpusRows.filter(row => row[0] === "1").map(row => parseInt(row[1], 16)));
  for (let point = 0; point <= 0x10ffff; point++) {
    if (point >= 0xd800 && point <= 0xdfff || listed.has(point)) continue;
    const value = String.fromCodePoint(point);
    assert.equal(normalizeNicknameNFC(value), value, `NFC unlisted U+${point.toString(16)}`);
  }
});

test("nickname NFC ignores host Unicode version including new combining characters", () => {
  const original = String.prototype.normalize;
  String.prototype.normalize = function () { throw new Error("Runtime-dependent NFC used"); };
  try {
    // Unicode 16/17 marks and compositions are inert under PG17/Unicode15.1.
    for (const point of [0x0897, 0x1add, 0x113c5, 0x16121]) {
      const value = String.fromCodePoint(point);
      assert.equal(normalizeNicknameNFC(`a\u0301${value}\u0323`), `á${value}\u0323`);
    }
    assert.equal(validateNickname(" e\u0301 ").nickname, "é");
    assert.equal(normalizeNicknameNFC("\u1100\u1161\u11a8"), "각");
    assert.equal(normalizeNicknameNFC("a\u0315\u0300"), "à\u0315");
    assert.equal(normalizeNicknameNFC("\ud800"), "\ud800");
    assert.equal(validateNickname("\ud800").valid, false);
    assert.equal(normalizeNicknameNFC("\u0344"), "\u0308\u0301");
  } finally { String.prototype.normalize = original; }
});
