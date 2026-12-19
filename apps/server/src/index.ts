/**
 * Command-line / Docker entry point for a self-hosted AfterHours server.
 * Every setting comes from environment variables (see .env.example).
 */
import { join } from "node:path";
import { startAfterHours } from "./server.ts";

const env = process.env;
const list = (v: string | undefined, def: string[] = []) => (v === undefined ? def : v.split(",").map((s) => s.trim()).filter(Boolean));

if (!env.AH_SECRET) console.warn("[afterhours] AH_SECRET not set: using a random secret. Sessions will not survive a restart.");

const server = await startAfterHours({
  port: Number(env.PORT ?? 8787),
  host: env.HOST || "0.0.0.0",
  secret: env.AH_SECRET,
  origins: list(env.ALLOWED_ORIGINS),
  maxRoomSize: Number(env.MAX_ROOM_SIZE ?? 8),
  dataFile: env.DATA_FILE ?? "",
  stunUrls: env.STUN_URLS === undefined ? undefined : list(env.STUN_URLS),
  turnUrls: list(env.TURN_URLS),
  turnSecret: env.TURN_SECRET,
  cfTurnKeyId: env.CF_TURN_KEY_ID,
  cfTurnKeyToken: env.CF_TURN_KEY_TOKEN,
  meteredTurnDomain: env.METERED_TURN_DOMAIN,
  meteredTurnApiKey: env.METERED_TURN_API_KEY,
  youtubeApiKey: env.YOUTUBE_API_KEY,
  // Serve the bundled web app when present (server package / Docker), so one process is a complete AfterHours.
  webDir: env.WEB_DIR || undefined,
  mode: "server",
  lanHttps: env.LAN_HTTPS === "1" ? { port: Number(env.LAN_HTTPS_PORT ?? 8788), certDir: env.CERT_DIR || join(process.cwd(), "data") } : null,
  publicUrl: env.PUBLIC_URL || undefined,
  trustProxy: !!env.TRUST_PROXY,
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await server.stop();
    process.exit(0);
  });
}
