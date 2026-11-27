import test from "node:test";
import assert from "node:assert/strict";
import { createSubmitHandler, type Config } from "../_shared/submit-handler.ts";
import { parseConfirmation } from "../../../leaderboard/client.js";

// Intentionally fake credentials; all upstream HTTP is injected, no real network.
const uid = "10000000-0000-4000-8000-000000000001";
const submission = "20000000-0000-4000-8000-000000000001";
const token = "testheader.testpayload.testsignature";
const payload = () => ({ submission_id: submission, ruleset: "classic-20-v1", round_score: 3, nickname: "青蛇🐍" });
const config: Config = { url: "https://isolated.example.invalid", publishableKey: "test-public-key", secretKey: "test-server-key", allowedOrigins: ["http://127.0.0.1:4173"] };
const accepted = (body = payload()) => ({ ok: true, result: {
  accepted: true, submission_id: body.submission_id, ruleset: body.ruleset, round_score: body.round_score, improved: true,
  remote_best: { nickname: body.nickname, score: body.round_score, rank: 11, achieved_at: "2026-11-24T00:00:00.000Z" },
} });
function request(body: unknown = payload(), headers: Record<string, string> = {}, method = "POST") {
  return new Request("https://isolated.example.invalid/functions/v1/submit-score", {
    method, headers: { Origin: config.allowedOrigins[0], "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...headers },
    body: ["GET", "OPTIONS"].includes(method) ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
function fixture(options: { authStatus?: number; authBody?: unknown; rpcStatus?: number; rpcBody?: unknown; timeoutMs?: number; hang?: boolean } = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  const handler = createSubmitHandler({ ...config, timeoutMs: options.timeoutMs }, async (url, init) => {
    calls.push({ url, init });
    if (options.hang) return await new Promise<Response>(() => {});
    if (url.endsWith("/auth/v1/user")) return Response.json(options.authBody ?? { id: uid, role: "authenticated", aud: "authenticated", is_anonymous: true }, { status: options.authStatus ?? 200 });
    assert.equal(url, `${config.url}/rest/v1/rpc/submit_score_internal`);
    return Response.json(options.rpcBody ?? accepted(), { status: options.rpcStatus ?? 200 });
  });
  return { handler, calls };
}

test("authenticated submission uses verified ownership and separate backend credentials", async () => {
  const { handler, calls } = fixture();
  const response = await handler(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), config.allowedOrigins[0]);
  assert.equal(parseConfirmation(await response.json(), payload()).remote_best.rank, 11);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].init.headers, { apikey: config.publishableKey, Authorization: `Bearer ${token}` });
  assert.equal((calls[1].init.headers as Record<string, string>).apikey, config.secretKey);
  assert.equal((calls[1].init.headers as Record<string, string>).Authorization, undefined);
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { p_user_id: uid, p_submission_id: submission, p_ruleset: "classic-20-v1", p_score: 3, p_nickname: "青蛇🐍" });
  assert.equal(calls[0].init.redirect, "error");
});

test("public key alone, missing token and malformed bearer never reach upstream", async () => {
  for (const Authorization of ["", "Bearer test-public-key", "Bearer sb_publishable_EXAMPLE", "Bearer sb_secret_EXAMPLE", "Basic abc", `Bearer ${token} extra`]) {
    const { handler, calls } = fixture();
    assert.equal((await handler(request(payload(), { Authorization, apikey: config.publishableKey }))).status, 401);
    assert.equal(calls.length, 0);
  }
});

test("forged, expired, wrong-project and legacy application JWT rejection from Auth never writes", async () => {
  for (const authStatus of [401, 403]) {
    const { handler, calls } = fixture({ authStatus, authBody: { message: "invalid token" } });
    const response = await handler(request());
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: { code: "unauthorized" } });
    assert.equal(calls.length, 1);
  }
  for (const authBody of [{ id: uid, role: "service_role", aud: "authenticated" }, { id: "not-a-uuid", role: "authenticated", aud: "authenticated" }, { id: uid, role: "authenticated", aud: "another-project" }]) {
    const { handler, calls } = fixture({ authBody });
    assert.equal((await handler(request())).status, 401);
    assert.equal(calls.length, 1);
  }
});

test("owner, rank, URL and moderation injection are refused before Auth", async () => {
  for (const field of ["user_id", "guest_id", "rank", "local_best", "achieved_at", "hidden", "projectUrl", "secretKey"]) {
    const { handler, calls } = fixture();
    assert.equal((await handler(request({ ...payload(), [field]: "attacker-controlled" }))).status, 400);
    assert.equal(calls.length, 0);
  }
});

test("score and schema boundaries reject invalid values and retain zero/397", async () => {
  for (const value of [-1, 0.1, 398, "3", null, true, 1e30]) {
    const { handler, calls } = fixture();
    assert.equal((await handler(request({ ...payload(), round_score: value }))).status, 400);
    assert.equal(calls.length, 0);
  }
  for (const round_score of [0, 397]) {
    const body = { ...payload(), round_score };
    const { handler } = fixture({ rpcBody: accepted(body) });
    assert.equal((await handler(request(body))).status, 200);
  }
  for (const body of [[], null, {}, { ...payload(), ruleset: "future-rules" }, { ...payload(), submission_id: "guest-1" }]) {
    assert.equal((await fixture().handler(request(body))).status, 400);
  }
});

test("nickname normalization and Unicode validation match the shared frontend rules", async () => {
  for (const nickname of ["青蛇", "🐍".repeat(12), "👨‍👩‍👧‍👦", "<img>", "é", "\u088f", "\u{1fae9}", "\u1c89"]) {
    const body = { ...payload(), nickname };
    const { handler } = fixture({ rpcBody: accepted(body) });
    assert.equal((await handler(request(body))).status, 200, nickname);
  }
  const { handler, calls } = fixture({ rpcBody: accepted({ ...payload(), nickname: "é" }) });
  assert.equal((await handler(request({ ...payload(), nickname: " e\u0301 " }))).status, 200);
  assert.equal(JSON.parse(String(calls[1].init.body)).p_nickname, "é");
  for (const nickname of ["", " ", "🐍".repeat(13), "a\n蛇", "a\u202eb", "\u200d", "\u0301", "\ud800", "\u00ad"]) {
    assert.equal((await fixture().handler(request({ ...payload(), nickname }))).status, 400);
  }
});

test("body media type, JSON and UTF-8 errors are bounded and never forwarded", async () => {
  assert.equal((await fixture().handler(request(payload(), { "Content-Type": "text/plain" }))).status, 415);
  assert.equal((await fixture().handler(request("{broken"))).status, 400);
  assert.equal((await fixture().handler(request(" ".repeat(2049)))).status, 413);
  assert.equal((await fixture().handler(request(payload(), { "Content-Length": "2049" }))).status, 413);
  const invalid = new Request("https://isolated.example.invalid", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: new Uint8Array([0xff]) });
  assert.equal((await fixture().handler(invalid)).status, 400);
});

test("chunked body size is checked without trusting content-length", async () => {
  const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(1024)); controller.enqueue(new Uint8Array(1025)); controller.close(); } });
  const init: RequestInit & { duplex: string } = { method: "POST", body, duplex: "half", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": "1" } };
  const { handler, calls } = fixture();
  assert.equal((await handler(new Request("https://isolated.example.invalid", init))).status, 413);
  assert.equal(calls.length, 0);
});

test("CORS preflight permits only configured origins, and is not used as authentication", async () => {
  const { handler, calls } = fixture();
  assert.equal((await handler(request(undefined, { Authorization: "" }, "OPTIONS"))).status, 204);
  for (const Origin of ["https://attacker.invalid", "null", "http://127.0.0.1:4173.evil.invalid"]) {
    const response = await handler(request(undefined, { Origin }, "OPTIONS"));
    assert.equal(response.status, 403); assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
  }
  assert.equal((await handler(request(undefined, {}, "GET"))).status, 405);
  assert.equal(calls.length, 0);
  const noOrigin = request(); noOrigin.headers.delete("origin");
  assert.equal((await handler(noOrigin)).status, 200);
});

test("RPC policy failures become explicit statuses with safe Retry-After", async () => {
  for (const [code, status] of [["rate_limited", 429], ["submission_conflict", 409], ["participant_unavailable", 403], ["unavailable", 503]] as const) {
    const { handler } = fixture({ rpcBody: { ok: false, error: { code, retry_after: 22, private_detail: "must-not-escape" } } });
    const response = await handler(request());
    assert.equal(response.status, status);
    assert.deepEqual(await response.json(), { error: { code } });
    assert.equal(response.headers.get("Retry-After"), code === "rate_limited" ? "22" : null);
  }
});

test("database outage and rejected privileges never turn into a success or leak detail", async () => {
  const { handler } = fixture({ rpcStatus: 403, rpcBody: { message: "private table permission denied", user_id: uid } });
  const response = await handler(request());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: { code: "unavailable" } });
  assert.equal((await fixture({ authStatus: 500 }).handler(request())).status, 503);
});

test("hanging upstream is aborted with an independent deadline", async () => {
  const { handler, calls } = fixture({ hang: true, timeoutMs: 5 });
  assert.equal((await handler(request())).status, 503);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.signal?.aborted, true);
});

test("unknown rank is allowed after confirmation, malformed confirmations are not", async () => {
  const good = accepted();
  const unknownRank = { ...good, result: { ...good.result, remote_best: { ...good.result.remote_best, rank: null } } };
  const response = await fixture({ rpcBody: unknownRank }).handler(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).remote_best.rank, null);
  for (const rpcBody of [{ ok: true }, { ...good, result: { ...good.result, submission_id: uid } }, { ...good, result: { ...good.result, remote_best: { ...good.result.remote_best, score: 398 } } }]) {
    assert.equal((await fixture({ rpcBody }).handler(request())).status, 503);
  }
});

test("confirmation whitelist removes internal ownership and moderation data", async () => {
  const good = accepted();
  const response = await fixture({ rpcBody: { ...good, result: { ...good.result, user_id: uid, remote_best: { ...good.result.remote_best, user_id: uid, moderation_note: "private" } } } }).handler(request());
  const data = await response.json();
  assert.deepEqual(Object.keys(data).sort(), ["accepted", "improved", "remote_best", "round_score", "ruleset", "submission_id"]);
  assert.deepEqual(Object.keys(data.remote_best).sort(), ["achieved_at", "nickname", "rank", "score"]);
});

test("lower score confirmation retains the old best and nickname", async () => {
  const good = accepted();
  const response = await fixture({ rpcBody: { ...good, result: { ...good.result, improved: false, remote_best: { ...good.result.remote_best, score: 20, nickname: "此前昵称" } } } }).handler(request());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).remote_best.score, 20);
});

test("server-only legacy key support never forwards the user's JWT into privileged RPC", async () => {
  const calls: RequestInit[] = [];
  const handler = createSubmitHandler({ ...config, secretKey: "testservice.testpayload.testsignature" }, async (_url, init) => {
    calls.push(init);
    return Response.json(calls.length === 1 ? { id: uid, role: "authenticated", aud: "authenticated" } : accepted());
  });
  assert.equal((await handler(request())).status, 200);
  assert.equal((calls[1].headers as Record<string, string>).Authorization, "Bearer testservice.testpayload.testsignature");
});

test("bad configuration fails closed before any transport can run", () => {
  for (const override of [{ url: "http://remote.invalid" }, { url: "https://host.invalid/path" }, { secretKey: "" }, { secretKey: config.publishableKey }, { allowedOrigins: ["*"] }]) {
    assert.throws(() => createSubmitHandler({ ...config, ...override }));
  }
});
