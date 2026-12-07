import crypto from "node:crypto";
import express from "express";
import { assertConfig, config } from "./config.js";
import { migrate, pool } from "./db.js";
import apiRouter from "./routes-api.js";
import { handleTelegramUpdate, registerBot } from "./telegram.js";

assertConfig();
await migrate();

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(express.json({ limit: "64kb" }));

app.get("/healthz", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});

app.use("/api", apiRouter);

const secretOk = (got) => {
  const a = Buffer.from(String(got || ""));
  const b = Buffer.from(config.webhookSecret);
  return config.webhookSecret && a.length === b.length && crypto.timingSafeEqual(a, b);
};

app.post("/webhook/telegram", async (req, res) => {
  if (!secretOk(req.header("x-telegram-bot-api-secret-token"))) return res.sendStatus(401);
  try {
    // Answer pre-checkout queries before acknowledging: Telegram gives us 10s.
    await handleTelegramUpdate(req.body || {});
    res.json({ ok: true });
  } catch (err) {
    console.error("Telegram update failed:", err);
    // 500 makes Telegram retry; grants are idempotent per charge id.
    res.status(500).json({ ok: false });
  }
});

app.use(express.static(new URL("../public", import.meta.url).pathname, { maxAge: "5m" }));

app.use("/api", (_req, res) => res.status(404).json({ error: "Not found" }));

app.use((err, _req, res, _next) => {
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid JSON" });
  console.error(err);
  if (err.telegram) return res.status(502).json({ error: "Telegram is not responding, please try again." });
  res.status(500).json({ error: "Internal server error" });
});

const server = app.listen(config.port, async () => {
  console.log(`IntelBase listening on :${config.port}${config.devMode ? " (DEV_MODE)" : ""}`);
  if (config.publicUrl && config.botToken) {
    try {
      await registerBot();
      console.log(`Telegram webhook registered at ${config.publicUrl}/webhook/telegram`);
    } catch (err) {
      console.error("Could not register Telegram webhook:", err.message);
    }
  } else {
    console.log("PUBLIC_URL not set: Telegram webhook not registered.");
  }
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    server.close(() => pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
