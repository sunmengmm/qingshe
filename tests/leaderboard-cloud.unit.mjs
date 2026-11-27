import test from "node:test";
import assert from "node:assert/strict";
import { createAnonymousAuth, createSessionStorage } from "../leaderboard/auth.js";
import { createCloudTransport } from "../leaderboard/transport.js";
import { createLeaderboardClient } from "../leaderboard/client.js";
import { isConfigured } from "../leaderboard/config.js";
import { LeaderboardState } from "../leaderboard/state.js";
import { createCaptcha } from "../leaderboard/captcha.js";

const config = { enabled: true, projectUrl: "https://abcdefghijklmnopqrst.supabase.co", publishableKey: "sb_publishable_fixture", allowedAppOrigins: ["http://127.0.0.1:4173"] };
const payload = { submission_id: "11111111-1111-4111-8111-111111111111", nickname: "青蛇", round_score: 0, ruleset: "classic-20-v1" };
const board = { top10: [], me: null, identity: "unsubmitted", as_of: "2026-11-25T00:00:00Z" };
const ok = data => Response.json(data);
const denied = (status, headers) => new Response("sensitive upstream details", { status, headers });
const memory = () => {
  const map = new Map();
  return { getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
};
function authFixture({ stored = false, storage = memory(), signupError, sessionError } = {}) {
  let current = stored ? { user: { id: "user-one" }, access_token: "fixture-jwt" } : null;
  let callback;
  const calls = { loaded: 0, signups: 0, challenges: 0 };
  if (stored) storage.setItem("qingshe-auth-abcdefghijklmnopqrst", "present");
  const api = {
    onAuthStateChange(fn) { callback = fn; },
    async getSession() { return { data: { session: current }, error: sessionError }; },
    async refreshSession() { return this.getSession(); },
    async signInAnonymously(options) {
      calls.signups++;
      assert.equal(options.options.captchaToken, "captcha-fixture");
      if (signupError) return { error: signupError };
      current = { user: { id: "user-one" }, access_token: "fixture-jwt" };
      callback("SIGNED_IN", current);
      return { data: { session: current } };
    },
  };
  const auth = createAnonymousAuth(config, { storage, locks: null, loadSDK: async () => {
    calls.loaded++;
    return (_url, _key, options) => { assert.equal(options.auth.detectSessionInUrl, false); return { auth: api }; };
  } });
  return { auth, api, calls, challenge: async () => { calls.challenges++; return "captcha-fixture"; }, setSession(next) { current = next; callback?.("SIGNED_IN", next); } };
}

test("configuration rejects secrets, foreign URLs/origins and disabled config", () => {
  assert.equal(isConfigured(config, "http://127.0.0.1:4173"), true);
  for (const update of [{ publishableKey: "sb_secret_wrong" }, { publishableKey: "eyJ.legacy.service" }, { enabled: false }, { projectUrl: config.projectUrl + "/redirect" }, { projectUrl: "http://abcdefghijklmnopqrst.supabase.co" }]) assert.equal(isConfigured({ ...config, ...update }, config.allowedAppOrigins[0]), false);
  assert.equal(isConfigured(config, "https://sunmengmm.github.io"), false);
  for (const submitFunction of ["../other", "https://example.com", "/submit-score", "a?b", "a#b"]) assert.equal(isConfigured({ ...config, submitFunction }, config.allowedAppOrigins[0]), false);
});

test("deployed function slug can differ from its dashboard display name without changing project or auth", async () => {
  const auth = { revision: 0, ensureSession: async () => ({ id: "one", token: "fixture-token", revision: 0 }) };
  const api = createCloudTransport({ ...config, submitFunction: "swift-endpoint" }, { auth, fetcher: async (url, init) => {
    assert.equal(url, config.projectUrl + "/functions/v1/swift-endpoint");
    assert.equal(init.headers.Authorization, "Bearer fixture-token");
    return ok({ accepted: true });
  } });
  await api.submitRound(payload);
});

test("test mode without a mock cannot activate configured cloud or CAPTCHA", async () => {
  const client = createLeaderboardClient({ testMode: true, config, challenge: () => assert.fail("CAPTCHA in test mode") });
  assert.equal(client.available, false);
  await assert.rejects(client.getLeaderboard(), { code: "unavailable" });
});

test("first public read does not load SDK, restore tokens or register", async () => {
  const fixture = authFixture();
  const api = createCloudTransport(config, { auth: fixture.auth, fetcher: async (url, init) => {
    assert.equal(url, config.projectUrl + "/rest/v1/rpc/get_leaderboard");
    assert.equal(init.headers.Authorization, undefined);
    assert.equal(init.cache, "no-store"); assert.equal(init.credentials, "omit"); assert.equal(init.redirect, "error");
    return ok(board);
  } });
  assert.deepEqual(await api.getLeaderboard(), board);
  assert.deepEqual(fixture.calls, { loaded: 0, signups: 0, challenges: 0 });
});

test("one voluntary signup serves concurrent submissions and later reads", async () => {
  const fixture = authFixture();
  const options = { challenge: fixture.challenge };
  const [a, b] = await Promise.all([fixture.auth.ensureSession(options), fixture.auth.ensureSession(options)]);
  assert.equal(a.id, b.id);
  assert.equal((await fixture.auth.session()).id, a.id);
  assert.deepEqual(fixture.calls, { loaded: 1, signups: 1, challenges: 1 });
});

test("stored identity skips CAPTCHA and new registration", async () => {
  const fixture = authFixture({ stored: true });
  assert.equal((await fixture.auth.ensureSession({ challenge: fixture.challenge })).id, "user-one");
  assert.equal(fixture.calls.signups, 0); assert.equal(fixture.calls.challenges, 0);
});

test("storage failure keeps the current page identity in memory", async () => {
  const storage = createSessionStorage(() => { throw Error("blocked"); });
  storage.setItem("session", "one"); assert.equal(storage.getItem("session"), "one");
  assert.equal(storage.persistent, false);
  storage.removeItem("session"); assert.equal(storage.getItem("session"), null);
  const fixture = authFixture({ storage });
  await fixture.auth.ensureSession({ challenge: fixture.challenge });
  await fixture.auth.ensureSession({ challenge: fixture.challenge });
  assert.equal(fixture.calls.signups, 1);
});

test("removing persistent storage does not resurrect a stale memory copy", () => {
  const disk = memory(); const storage = createSessionStorage(() => disk);
  storage.setItem("session", "old"); disk.removeItem("session");
  assert.equal(storage.getItem("session"), null);
});

test("cancelled CAPTCHA cannot create an identity or submit a score", async () => {
  const fixture = authFixture(); const controller = new AbortController(); let writes = 0;
  const api = createCloudTransport(config, { auth: fixture.auth, fetcher: () => { writes++; }, challenge: async () => { controller.abort(); return "captcha-fixture"; } });
  await assert.rejects(api.submitRound(payload, { signal: controller.signal }), { code: "cancelled" });
  assert.equal(fixture.calls.signups, 0); assert.equal(writes, 0);
});

test("signup rejection never falls through into a score write", async () => {
  const fixture = authFixture({ signupError: { status: 429 } });
  const api = createCloudTransport(config, { auth: fixture.auth, challenge: fixture.challenge, fetcher: () => assert.fail("write") });
  await assert.rejects(api.submitRound(payload), { code: "auth_rate_limited" });
  assert.equal(fixture.calls.signups, 1);
});

test("401 refreshes once, reuses request identity and never registers again", async () => {
  let refreshes = 0; const bodies = []; const headers = [];
  const auth = { revision: 0, ensureSession: async () => ({ id: "same", token: "old", revision: 0 }), session: async ({ refresh }) => { assert.equal(refresh, true); refreshes++; return { id: "same", token: "new", revision: 0 }; } };
  const api = createCloudTransport(config, { auth, fetcher: async (_url, init) => { bodies.push(init.body); headers.push(init.headers); return bodies.length === 1 ? denied(401) : ok({ accepted: true }); } });
  assert.equal((await api.submitRound(payload)).accepted, true);
  assert.equal(refreshes, 1); assert.equal(bodies[0], bodies[1]);
  assert.equal(headers[0].Authorization, "Bearer old"); assert.equal(headers[1].Authorization, "Bearer new");
  assert.equal(headers[1].apikey, config.publishableKey);
});

test("a second 401 stops; a refreshed different owner never receives the retry", async () => {
  for (const id of ["same", "different"]) {
    let calls = 0;
    const auth = { revision: 0, ensureSession: async () => ({ id: "same", token: "old", revision: 0 }), session: async () => ({ id, token: "new", revision: 0 }) };
    const api = createCloudTransport(config, { auth, fetcher: async () => { calls++; return denied(401); } });
    await assert.rejects(api.submitRound(payload), { code: id === "same" ? "unauthorized" : "identity_lost" });
    assert.equal(calls, id === "same" ? 2 : 1);
  }
});

test("uncertain retry is bound to its first identity even after a new session appears", async () => {
  const fixture = authFixture({ stored: true }); let calls = 0;
  const api = createCloudTransport(config, { auth: fixture.auth, fetcher: async () => { calls++; throw Error("offline"); }, challenge: fixture.challenge });
  await assert.rejects(api.submitRound(payload), { code: "network" });
  fixture.setSession({ user: { id: "other" }, access_token: "other-jwt" });
  await assert.rejects(api.submitRound(payload), { code: "identity_changed" });
  assert.equal(calls, 1); assert.equal(fixture.calls.signups, 0);
});

test("personal read losing its session uses public real data with an unrecognized identity", async () => {
  const headers = [];
  const auth = { revision: 0, session: async ({ refresh } = {}) => refresh ? null : ({ id: "one", token: "old" }) };
  const api = createCloudTransport(config, { auth, fetcher: async (_url, init) => { headers.push(init.headers); return headers.length === 1 ? denied(401) : ok(board); } });
  assert.equal((await api.getLeaderboard()).identity, "unrecognized");
  assert.equal(headers[1].Authorization, undefined);
});

test("identity change discards an in-flight personal read", async () => {
  let finish; const auth = { revision: 0, session: async () => ({ id: "one", token: "old" }) };
  const api = createCloudTransport(config, { auth, fetcher: () => new Promise(resolve => { finish = resolve; }) });
  const pending = api.getLeaderboard();
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  auth.revision++; finish(ok(board));
  await assert.rejects(pending, { code: "identity_changed" });
});

test("429 respects bounded Retry-After without a hidden automatic retry", async () => {
  let now = 0, calls = 0;
  const auth = { revision: 0, ensureSession: async () => ({ id: "one", token: "jwt", revision: 0 }) };
  const api = createCloudTransport(config, { auth, now: () => now, fetcher: async () => { calls++; return denied(429, { "Retry-After": "12" }); } });
  await assert.rejects(api.submitRound(payload), { code: "rate_limited", retryAfter: 12 });
  now = 1000;
  await assert.rejects(api.submitRound(payload), { code: "rate_limited", retryAfter: 11 });
  assert.equal(calls, 1);
  now = 12000;
  await assert.rejects(api.submitRound(payload), { code: "rate_limited" }); assert.equal(calls, 2);
});

test("5xx, malformed JSON and oversized streams are failures, never empty boards", async () => {
  for (const response of [denied(500), denied(503), new Response("not json", { headers: { "Content-Type": "application/json" } }), ok({ large: "x".repeat(20000) })]) {
    const api = createCloudTransport(config, { auth: { session: async () => null, revision: 0 }, fetcher: async () => response });
    await assert.rejects(api.getLeaderboard(), error => ["service_unavailable", "invalid_response"].includes(error.code) && !error.message.includes("sensitive"));
  }
});

test("24-hour round expiry and identity changes require a new round", () => {
  let now = 0;
  const state = new LeaderboardState(() => now);
  state.newRound("one"); state.finishRound(0); state.nickname = "青蛇";
  now = 86400000; assert.equal(state.beginSubmission(() => "expired"), null); assert.match(state.error, /24/);
  state.newRound("two"); state.finishRound(1); state.beginSubmission(() => "active");
  state.identityChanged(); state.nickname = "换昵称";
  assert.equal(state.beginSubmission(() => "changed"), null); assert.equal(state.identityBlocked, true);
  state.newRound("three"); assert.equal(state.identityBlocked, false);
});

test("CAPTCHA fits narrow panels and cancellation removes a live widget", async () => {
  const controller = new AbortController(); let removed = 0, cleared = 0;
  const container = { hidden: true, clientWidth: 284, replaceChildren() { cleared++; } };
  const challenge = createCaptcha(container, "fixture-site", async () => ({
    render(_container, options) { assert.equal(options.size, "compact"); setTimeout(() => controller.abort(), 1); return "widget"; },
    remove(id) { assert.equal(id, "widget"); removed++; },
  }));
  await assert.rejects(challenge({ signal: controller.signal }), { code: "cancelled" });
  assert.equal(container.hidden, true); assert.equal(removed, 1); assert.equal(cleared, 1);
});
