import { loadTurnstile } from "./browser-assets.js";
import { LeaderboardError, withDeadline } from "./client.js";

export function createCaptcha(container, siteKey, load = loadTurnstile) {
  return async ({ signal } = {}) => {
    if (!siteKey || !container) throw new LeaderboardError("captcha_unavailable");
    let api, widget;
    container.hidden = false;
    try {
      return await withDeadline(async activeSignal => {
        api = await load();
        if (activeSignal.aborted) throw new LeaderboardError("cancelled");
        return new Promise((resolve, reject) => {
          const fail = () => reject(new LeaderboardError("captcha_failed"));
          widget = api.render(container, {
            sitekey: siteKey, theme: "dark", size: container.clientWidth < 300 ? "compact" : "flexible", retry: "never",
            "response-field": false, "refresh-expired": "never",
            callback: token => typeof token === "string" && token ? resolve(token) : fail(),
            "error-callback": fail, "expired-callback": fail, "timeout-callback": fail,
          });
        });
      }, { signal, timeoutMs: 120000 });
    } catch (error) {
      if (error.code === "cancelled") throw error;
      throw new LeaderboardError(error.code === "timeout" ? "captcha_timeout" : "captcha_failed");
    } finally {
      if (widget !== undefined) api?.remove(widget);
      container.replaceChildren();
      container.hidden = true;
    }
  };
}
