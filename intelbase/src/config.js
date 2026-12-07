// Central place for every environment variable the app reads.

const bool = (v) => ["1", "true", "yes", "on"].includes(String(v ?? "").toLowerCase());
const int = (v, d) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
};

export const config = {
  port: int(process.env.PORT, 8787),
  databaseUrl: process.env.DATABASE_URL || "postgres://postgres:postgres@localhost:5432/intelbase",

  botToken: process.env.TELEGRAM_BOT_TOKEN || "",
  // Public HTTPS base URL of this server (e.g. https://intelbase.example.com).
  // When set, the bot webhook and menu button are registered on startup.
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/+$/, ""),
  // Random string Telegram echoes back in X-Telegram-Bot-Api-Secret-Token.
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || "",
  initDataMaxAgeSeconds: int(process.env.INITDATA_MAX_AGE_SECONDS, 86400),
  supportContact: process.env.SUPPORT_CONTACT || "",

  hibpKey: process.env.HIBP_API_KEY || "",
  vtKey: process.env.VT_API_KEY || "",
  hackcheckKey: process.env.HACKCHECK_API_KEY || "",
  spiderfootUrl: (process.env.SPIDERFOOT_API_URL || "").replace(/\/+$/, ""),
  spiderfootWaitSeconds: int(process.env.SPIDERFOOT_WAIT_SECONDS, 45),

  starterCredits: int(process.env.STARTER_CREDITS, 0),
  reconCooldownSeconds: int(process.env.RECON_COOLDOWN_SECONDS, 5),

  // Local testing only: lets the browser act as a fake Telegram user and
  // grant itself credits. Never enable in production.
  devMode: bool(process.env.DEV_MODE),
};

export function assertConfig() {
  const problems = [];
  if (!config.botToken && !config.devMode) {
    problems.push("TELEGRAM_BOT_TOKEN is required (or set DEV_MODE=true for local testing)");
  }
  if (config.publicUrl && !config.webhookSecret) {
    problems.push("TELEGRAM_WEBHOOK_SECRET is required when PUBLIC_URL is set");
  }
  if (config.webhookSecret && !/^[A-Za-z0-9_-]{1,256}$/.test(config.webhookSecret)) {
    problems.push("TELEGRAM_WEBHOOK_SECRET may only contain A-Z, a-z, 0-9, _ and -");
  }
  if (problems.length) {
    throw new Error("Configuration error:\n - " + problems.join("\n - "));
  }
}
