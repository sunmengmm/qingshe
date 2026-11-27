import { readFile } from "node:fs/promises";

// Network-level fixtures exercise the real vendored SDK and production UI.
// Every external request is intercepted: no CAPTCHA solving or cloud access.
export async function installCloudFixture(context, options = {}) {
  const url = "https://abcdefghijklmnopqrst.supabase.co";
  const config = await readFile(new URL("../../leaderboard/config.js", import.meta.url), "utf8");
  await context.route("**/leaderboard/config.js", route => route.fulfill({ contentType: "text/javascript", body: config
    .replace("enabled: false", "enabled: true")
    .replace(/projectUrl: "[^"]*"/, `projectUrl: "${url}"`)
    .replace(/publishableKey: "[^"]*"/, 'publishableKey: "sb_publishable_fixture"')
    .replace(/submitFunction: "[^"]*"/, 'submitFunction: "submit-score"')
    .replace(/turnstileSiteKey: "[^"]*"/, 'turnstileSiteKey: "fixture-site"')
    .replace(/allowedAppOrigins: \[[^\]]*\]/,
      `allowedAppOrigins: ${JSON.stringify([new URL(route.request().url()).origin])}`) }));
  const control = { signups: 0, reads: 0, submissions: [], challenges: 0, refreshes: 0, unknown: [], failSubmit: options.failSubmit || "", sdkLoads: 0 };
  const entries = new Map(), receipts = new Map();
  const timestamp = "2026-11-25T00:00:00.000Z";
  const idAt = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const subject = headers => {
    try { return JSON.parse(Buffer.from(headers.authorization.split(".")[1], "base64url").toString()).sub; } catch { return null; }
  };
  const user = id => ({ id, aud: "authenticated", role: "authenticated", is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: timestamp });
  const session = id => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const jwt = [Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"), Buffer.from(JSON.stringify({ sub: id, aud: "authenticated", role: "authenticated", exp, iss: `${url}/auth/v1` })).toString("base64url"), Buffer.from("fixture-signature").toString("base64url")].join(".");
    return { access_token: jwt, refresh_token: `fixture-refresh-${id}`, expires_in: 3600, expires_at: exp, token_type: "bearer", user: user(id) };
  };
  const board = id => {
    const rows = [...entries].map(([uid, value], index) => ({ uid, ...value, rank: index + 1 }));
    const strip = ({ uid, ...value }) => value;
    const me = rows.find(row => row.uid === id);
    return { top10: rows.slice(0, 10).map(strip), me: me ? strip(me) : null, identity: me ? "identified" : "unsubmitted", as_of: timestamp };
  };
  context.on("request", request => { if (request.url().endsWith("/assets/vendor/supabase/supabase.js")) control.sdkLoads++; });
  await context.route("https://**/*", async route => {
    const request = route.request(); const target = new URL(request.url());
    const send = (data, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "Retry-After", ...headers }, body: JSON.stringify(data) });
    if (target.hostname === "challenges.cloudflare.com") {
      control.challenges++;
      return route.fulfill({ contentType: "text/javascript", body: `window.turnstile = {
        render(element, options) {
          const button = document.createElement('button'); button.type = 'button'; button.textContent = '完成测试验证码';
          button.onclick = () => options.callback('fixture-captcha'); element.append(button); return 'fixture-widget';
        }, remove() {}
      };` });
    }
    if (target.origin !== url) { control.unknown.push(target.origin + target.pathname); return route.abort(); }
    if (request.method() === "OPTIONS") return send({}, 200, { "Access-Control-Allow-Headers": "authorization,apikey,content-type,x-client-info,x-supabase-api-version", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
    if (target.pathname === "/auth/v1/signup") {
      const body = request.postDataJSON();
      if (body.gotrue_meta_security?.captcha_token !== "fixture-captcha") return send({ msg: "captcha failed" }, 400);
      control.signups++; return send(session(idAt(control.signups)));
    }
    if (target.pathname === "/auth/v1/token") {
      control.refreshes++; const id = request.postDataJSON().refresh_token.replace("fixture-refresh-", "");
      return send(session(id));
    }
    if (target.pathname === "/auth/v1/user") return send(user(subject(request.headers())));
    if (target.pathname === "/rest/v1/rpc/get_leaderboard") { control.reads++; return send(board(subject(request.headers()))); }
    if (target.pathname === "/functions/v1/submit-score") {
      const payload = request.postDataJSON(); control.submissions.push(payload);
      const id = subject(request.headers()); if (!id) return send({}, 401);
      if (control.failSubmit === "429") { control.failSubmit = ""; return send({ error: { code: "rate_limited" } }, 429, { "Retry-After": "2" }); }
      if (control.failSubmit === "401") { control.failSubmit = ""; return send({}, 401); }
      if (control.failSubmit === "503") return send({}, 503);
      const receipt = `${id}:${payload.submission_id}`;
      if (!receipts.has(receipt)) {
        entries.set(id, { nickname: payload.nickname, score: payload.round_score, achieved_at: timestamp });
        receipts.set(receipt, { accepted: true, improved: true, ...payload, remote_best: board(id).me });
      }
      if (control.failSubmit === "lost") { control.failSubmit = ""; return route.abort(); }
      return send(receipts.get(receipt));
    }
    control.unknown.push(target.pathname); return route.abort();
  });
  return control;
}
