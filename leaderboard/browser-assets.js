const loading = new Map();

// Failed loads can be retried. These assets never block the game module.
function loadScript(url, ready) {
  if (ready()) return Promise.resolve(ready());
  if (!loading.has(url)) {
    loading.set(url, new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = url;
      script.async = true;
      const done = (error) => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        if (error) { script.remove(); loading.delete(url); reject(error); }
        else resolve(ready());
      };
      const timer = setTimeout(() => done(new Error("asset_timeout")), 8000);
      script.onload = () => done(ready() ? null : new Error("asset_invalid"));
      script.onerror = () => done(new Error("asset_unavailable"));
      document.head.append(script);
    }));
  }
  return loading.get(url);
}

export const loadAuthSDK = () => loadScript(new URL("../assets/vendor/supabase/supabase.js", import.meta.url).href, () => globalThis.supabase?.createClient);
export const loadTurnstile = () => loadScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", () => globalThis.turnstile);
