import fs from "node:fs/promises";
import pg from "pg";
import { config } from "./config.js";

// BIGINT columns come back as strings by default; Telegram IDs fit in a JS number.
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });

/** Applies schema.sql (idempotent). Retries while the database is starting up. */
export async function migrate({ attempts = 20 } = {}) {
  const sql = await fs.readFile(new URL("../schema.sql", import.meta.url), "utf8");
  for (let i = 1; ; i++) {
    try {
      await pool.query(sql);
      return;
    } catch (err) {
      if (i >= attempts || !["ECONNREFUSED", "57P03", "ENOTFOUND", "EAI_AGAIN"].includes(err.code)) throw err;
      console.log(`Waiting for database (${err.code})… attempt ${i}/${attempts}`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

export async function upsertUser({ id, username = null }) {
  const res = await pool.query(
    `INSERT INTO users (telegram_user_id, username, credits)
     VALUES ($1, $2, $3)
     ON CONFLICT (telegram_user_id)
     DO UPDATE SET username = COALESCE(EXCLUDED.username, users.username), updated_at = NOW()
     RETURNING telegram_user_id, username, tier, credits, created_at`,
    [id, username, config.starterCredits]
  );
  return res.rows[0];
}

export async function getWallet(telegramUserId) {
  const [userRes, txRes, totals] = await Promise.all([
    pool.query(
      `SELECT telegram_user_id, username, tier, credits, created_at FROM users WHERE telegram_user_id = $1`,
      [telegramUserId]
    ),
    pool.query(
      `SELECT id, pack_id, stars_amount, credits_granted, status, created_at
       FROM star_transactions WHERE telegram_user_id = $1
       ORDER BY created_at DESC LIMIT 25`,
      [telegramUserId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(stars_amount), 0)::int AS stars FROM star_transactions
       WHERE telegram_user_id = $1 AND status = 'paid'`,
      [telegramUserId]
    ),
  ]);
  return { user: userRes.rows[0], transactions: txRes.rows, totalStarsSpent: totals.rows[0].stars };
}

/** Records a Stars payment and grants credits exactly once per charge id. */
export async function grantCreditsFromStars({ chargeId, telegramUserId, username = null, packId, starsAmount, creditsGranted }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `INSERT INTO users (telegram_user_id, username, credits) VALUES ($1, $2, $3)
       ON CONFLICT (telegram_user_id)
       DO UPDATE SET username = COALESCE(EXCLUDED.username, users.username), updated_at = NOW()`,
      [telegramUserId, username, config.starterCredits]
    );
    const tx = await client.query(
      `INSERT INTO star_transactions
         (telegram_payment_charge_id, telegram_user_id, pack_id, stars_amount, credits_granted)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (telegram_payment_charge_id) DO NOTHING
       RETURNING id`,
      [chargeId, telegramUserId, packId, starsAmount, creditsGranted]
    );

    let credits;
    if (tx.rowCount === 0) {
      const existing = await client.query(`SELECT credits FROM users WHERE telegram_user_id = $1`, [telegramUserId]);
      credits = existing.rows[0]?.credits ?? 0;
    } else {
      const updated = await client.query(
        `UPDATE users SET credits = credits + $1, updated_at = NOW()
         WHERE telegram_user_id = $2 RETURNING credits`,
        [creditsGranted, telegramUserId]
      );
      credits = updated.rows[0].credits;
    }
    await client.query("COMMIT");
    return { alreadyProcessed: tx.rowCount === 0, credits };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Atomically deducts credits; never lets the balance go negative. */
export async function spendCredits(telegramUserId, cost) {
  const res = await pool.query(
    `UPDATE users SET credits = credits - $1, updated_at = NOW()
     WHERE telegram_user_id = $2 AND credits >= $1
     RETURNING credits`,
    [cost, telegramUserId]
  );
  return res.rowCount === 0 ? { ok: false } : { ok: true, remainingCredits: res.rows[0].credits };
}

export async function refundCredits(telegramUserId, amount) {
  if (amount <= 0) return null;
  const res = await pool.query(
    `UPDATE users SET credits = credits + $1, updated_at = NOW()
     WHERE telegram_user_id = $2 RETURNING credits`,
    [amount, telegramUserId]
  );
  return res.rows[0]?.credits ?? null;
}

export async function addCredits(telegramUserId, amount) {
  return refundCredits(telegramUserId, amount);
}

export async function addWatchlistTarget({ telegramUserId, vector, target, notes = "" }) {
  const res = await pool.query(
    `INSERT INTO watchlists (telegram_user_id, vector, target, notes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (telegram_user_id, vector, target)
     DO UPDATE SET notes = COALESCE(NULLIF(EXCLUDED.notes, ''), watchlists.notes), alert_enabled = TRUE
     RETURNING id, vector, target, notes, alert_enabled, last_checked_at, created_at`,
    [telegramUserId, vector, target, notes]
  );
  return res.rows[0];
}

export async function countWatchlistTargets(telegramUserId) {
  const res = await pool.query(`SELECT COUNT(*)::int AS n FROM watchlists WHERE telegram_user_id = $1`, [telegramUserId]);
  return res.rows[0].n;
}

export async function listWatchlistTargets(telegramUserId) {
  const res = await pool.query(
    `SELECT id, vector, target, notes, alert_enabled, last_checked_at, created_at
     FROM watchlists WHERE telegram_user_id = $1 ORDER BY created_at DESC`,
    [telegramUserId]
  );
  return res.rows;
}

export async function removeWatchlistTarget(telegramUserId, watchlistId) {
  const res = await pool.query(`DELETE FROM watchlists WHERE id = $1 AND telegram_user_id = $2`, [watchlistId, telegramUserId]);
  return res.rowCount > 0;
}

export async function touchWatchlistTarget(telegramUserId, vector, target) {
  await pool.query(
    `UPDATE watchlists SET last_checked_at = NOW()
     WHERE telegram_user_id = $1 AND vector = $2 AND target = $3`,
    [telegramUserId, vector, target]
  );
}
