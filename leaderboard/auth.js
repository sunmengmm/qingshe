import { loadAuthSDK } from "./browser-assets.js";
import { LeaderboardError, withDeadline } from "./client.js";

// Tokens stay in the SDK storage protocol, never in URLs or app diagnostics.
export function createSessionStorage(getStorage = () => globalThis.localStorage) {
  const memory = new Map();
  let persistent = true;
  return {
    get persistent() { return persistent; },
    getItem(key) {
      if (persistent) try {
        const value = getStorage().getItem(key);
        if (value === null) memory.delete(key); else memory.set(key, value);
        return value;
      } catch { persistent = false; }
      return memory.get(key) ?? null;
    },
    setItem(key, value) {
      memory.set(key, value);
      if (persistent) try { getStorage().setItem(key, value); } catch { persistent = false; }
    },
    removeItem(key) {
      memory.delete(key);
      if (persistent) try { getStorage().removeItem(key); } catch { persistent = false; }
    },
  };
}

const check = signal => { if (signal?.aborted) throw new LeaderboardError("cancelled"); };
const permanent = error => [400, 401, 403].includes(error?.status);

export function createAnonymousAuth(config, {
  loadSDK = loadAuthSDK, storage = createSessionStorage(), fetcher = globalThis.fetch,
  locks = globalThis.navigator?.locks, onIdentityChange = () => {},
} = {}) {
  const ref = new URL(config.projectUrl).hostname.split(".")[0];
  const storageKey = `qingshe-auth-${ref}`;
  const markerKey = `qingshe-participated-${ref}`;
  let sdkPromise, auth, signupPromise;
  let identity, revision = 0, lost = false;

  const observe = session => {
    const next = session?.user?.id || null;
    if (identity !== undefined && identity !== next) {
      revision++;
      if (identity) { lost = true; onIdentityChange(); }
    }
    identity = next;
  };
  async function getAuth() {
    if (!sdkPromise) sdkPromise = (async () => {
      const createClient = await loadSDK();
      const client = createClient(config.projectUrl, config.publishableKey, {
        auth: { storageKey, storage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
        global: { fetch: (url, init = {}) => fetcher(url, { ...init, cache: "no-store", credentials: "omit", redirect: "error", signal: AbortSignal.any([...(init.signal ? [init.signal] : []), AbortSignal.timeout(8000)]) }) },
      });
      auth = client.auth;
      // SDK callbacks run under its lock: never await SDK calls here.
      auth.onAuthStateChange((_event, session) => { observe(session); });
      return auth;
    })().catch(() => { sdkPromise = null; throw new LeaderboardError("auth_unavailable"); });
    return sdkPromise;
  }

  async function session({ signal, refresh = false, force = false } = {}) {
    check(signal);
    if (!auth && !force && !storage.getItem(storageKey)) return null;
    const sdk = await getAuth();
    check(signal);
    const result = await withDeadline(() => refresh ? sdk.refreshSession() : sdk.getSession(), { signal });
    check(signal);
    if (result.error) {
      if (permanent(result.error)) { observe(null); lost = true; throw new LeaderboardError("identity_lost"); }
      throw new LeaderboardError(result.error.status === 429 ? "auth_rate_limited" : "auth_unavailable");
    }
    const current = result.data?.session;
    observe(current);
    if (!current) return null;
    if (typeof current.access_token !== "string" || !current.access_token || typeof current.user?.id !== "string") throw new LeaderboardError("identity_lost");
    return { token: current.access_token, id: current.user.id, revision };
  }

  async function ensureSession({ signal, challenge, onPhase = () => {}, expectedId } = {}) {
    check(signal);
    let current = await session({ signal });
    if (current) {
      if (expectedId && expectedId !== current.id) throw new LeaderboardError("identity_changed");
      return current;
    }
    if (expectedId) throw new LeaderboardError("identity_lost");
    if (!signupPromise) {
      const create = async () => {
        current = await session({ signal, force: true });
        if (current) return current;
        check(signal);
        onPhase("captcha");
        const captchaToken = await challenge({ signal });
        check(signal);
        // Another tab may have signed in while this user solved the challenge.
        current = await session({ signal, force: true });
        if (current) return current;
        onPhase("auth");
        const sdk = await getAuth();
        check(signal);
        const result = await withDeadline(() => sdk.signInAnonymously({ options: { captchaToken } }), { signal });
        check(signal);
        if (result.error) throw new LeaderboardError(result.error.status === 429 ? "auth_rate_limited" : "captcha_failed");
        current = await session({ signal, force: true });
        if (!current) throw new LeaderboardError("identity_lost");
        return current;
      };
      signupPromise = (locks && storage.persistent
        ? locks.request(`qingshe-signup-${ref}`, { signal }, create)
        : create()).finally(() => { signupPromise = null; });
    }
    const result = await signupPromise;
    check(signal);
    return result;
  }

  return {
    session, ensureSession,
    get revision() { return revision; },
    get persistent() { return storage.persistent; },
    get unrecognized() { return lost || storage.getItem(markerKey) === "1"; },
    markSubmitted() { storage.setItem(markerKey, "1"); lost = false; },
  };
}
