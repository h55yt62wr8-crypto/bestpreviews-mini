import crypto from "node:crypto";
import { config } from "./config.js";

/**
 * Validates Telegram Mini App initData as described in
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 * Returns the Telegram user object, or null if the data is missing, forged or stale.
 */
export function verifyInitData(initDataRaw, botToken = config.botToken, maxAgeSeconds = config.initDataMaxAgeSeconds) {
  if (!initDataRaw || !botToken) return null;

  const params = new URLSearchParams(initDataRaw);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  params.delete("hash");

  const checkString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = crypto.createHmac("sha256", secretKey).update(checkString).digest();
  if (!crypto.timingSafeEqual(computed, Buffer.from(hash, "hex"))) return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate)) return null;
  if (maxAgeSeconds > 0 && Date.now() / 1000 - authDate > maxAgeSeconds) return null;

  try {
    const user = JSON.parse(params.get("user") || "null");
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

/** Express middleware: sets req.tgUser or answers 401. */
export function requireTelegramUser(req, res, next) {
  let user = verifyInitData(req.header("x-telegram-init-data"));

  if (!user && config.devMode) {
    const devId = Number(req.header("x-dev-user-id"));
    if (Number.isSafeInteger(devId) && devId > 0) {
      user = { id: devId, username: `dev${devId}`, first_name: "Dev" };
    }
  }

  if (!user) {
    return res.status(401).json({ error: "Open this app from Telegram (invalid or expired initData)." });
  }
  req.tgUser = user;
  next();
}
