import { createSubmitHandler } from "../_shared/submit-handler.ts";

// Operator-controlled secrets only. Never forward a caller-provided project URL/key.
try {
  const handler = createSubmitHandler({
    url: Deno.env.get("SUPABASE_URL") || "",
    publishableKey: Deno.env.get("QS_PUBLISHABLE_KEY") || "",
    secretKey: Deno.env.get("QS_SERVER_SECRET") || "",
    allowedOrigins: JSON.parse(Deno.env.get("QS_ALLOWED_ORIGINS") || "[]"),
  });
  Deno.serve(handler);
} catch {
  // Fail closed without logging environment values or a stack containing credentials.
  Deno.serve(() => Response.json({ error: { code: "unavailable" } }, { status: 503, headers: { "Cache-Control": "no-store" } }));
}
