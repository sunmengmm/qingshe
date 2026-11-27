// Public configuration only. Never put secret/service_role keys here.
export const leaderboardConfig = Object.freeze({
  enabled: true,
  projectUrl: "https://uvfgtdvrryyjddbjltnl.supabase.co",
  publishableKey: "sb_publishable_HeDSpeFKosqcTvUFXwYSWw_EAbH2Rs-",
  turnstileSiteKey: "0x4AAAAAAGQ3qyEg_rfrFkJO",
  // Dashboard display name is submit-score; the deployed URL slug is immutable.
  submitFunction: "swift-endpoint",
  // Live requests are enabled only from the GitHub Pages origin.
  allowedAppOrigins: ["https://sunmengmm.github.io"],
});

export function isConfigured(config, origin = globalThis.location?.origin) {
  return config?.enabled === true && /^https:\/\/[a-z]{20}\.supabase\.co$/.test(config.projectUrl) &&
    /^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey) &&
    /^[a-z][a-z0-9-]{0,62}$/.test(config.submitFunction ?? "submit-score") &&
    Array.isArray(config.allowedAppOrigins) && config.allowedAppOrigins.includes(origin);
}
