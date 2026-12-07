import express from "express";
import { requireTelegramUser } from "./auth.js";
import { config } from "./config.js";
import { SOURCES, VECTORS, normalizeTarget, publicSourceList } from "./connectors.js";
import * as db from "./db.js";
import { PACKS, createStarsInvoice } from "./telegram.js";

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const MAX_WATCHLIST = 50;
const lastRecon = new Map(); // userId -> timestamp, simple per-process cooldown
const inFlight = new Set();

// Public: what the frontend needs before the user is known.
router.get("/config", (_req, res) => {
  res.json({
    vectors: VECTORS,
    sources: publicSourceList(),
    packs: Object.entries(PACKS).map(([id, p]) => ({ id, ...p })),
    devMode: config.devMode,
  });
});

router.use(requireTelegramUser);
router.use(
  wrap(async (req, _res, next) => {
    req.dbUser = await db.upsertUser({ id: req.tgUser.id, username: req.tgUser.username || null });
    next();
  })
);

router.get(
  "/wallet",
  wrap(async (req, res) => {
    const { user, transactions, totalStarsSpent } = await db.getWallet(req.tgUser.id);
    res.json({
      telegramUserId: user.telegram_user_id,
      username: user.username,
      tier: user.tier,
      credits: user.credits,
      totalStarsSpent,
      transactions,
    });
  })
);

router.post(
  "/stars/invoice",
  wrap(async (req, res) => {
    const invoice = await createStarsInvoice(req.tgUser.id, req.body?.packId);
    if (!invoice) return res.status(400).json({ error: "Invalid packId" });
    res.json(invoice);
  })
);

router.get(
  "/watchlist",
  wrap(async (req, res) => {
    res.json({ items: await db.listWatchlistTargets(req.tgUser.id) });
  })
);

router.post(
  "/watchlist",
  wrap(async (req, res) => {
    const { vector, target, notes = "" } = req.body || {};
    const clean = VECTORS.includes(vector) ? normalizeTarget(vector, target) : null;
    if (!clean) return res.status(400).json({ error: `Enter a valid ${VECTORS.includes(vector) ? vector : "target type"}.` });
    if ((await db.countWatchlistTargets(req.tgUser.id)) >= MAX_WATCHLIST) {
      return res.status(400).json({ error: `Watchlist is limited to ${MAX_WATCHLIST} targets.` });
    }
    const item = await db.addWatchlistTarget({
      telegramUserId: req.tgUser.id,
      vector,
      target: clean,
      notes: String(notes).slice(0, 240),
    });
    res.status(201).json({ item });
  })
);

router.delete(
  "/watchlist/:id",
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: "Invalid watchlist id" });
    const removed = await db.removeWatchlistTarget(req.tgUser.id, id);
    if (!removed) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true, id });
  })
);

router.post(
  "/recon",
  wrap(async (req, res) => {
    const userId = req.tgUser.id;
    const { target, vector = "email", sources } = req.body || {};

    if (!VECTORS.includes(vector)) return res.status(400).json({ error: "Unknown target type" });
    const clean = normalizeTarget(vector, target);
    if (!clean) return res.status(400).json({ error: `Enter a valid ${vector}.` });

    const requested = Array.isArray(sources) && sources.length ? sources : Object.keys(SOURCES);
    // Only charge for sources that are configured and actually support this vector.
    const runnable = [...new Set(requested)].filter((s) => SOURCES[s]?.enabled() && SOURCES[s].vectors.includes(vector));
    if (!runnable.length) {
      return res.status(400).json({ error: `None of the selected sources can check a ${vector} right now.` });
    }

    if (inFlight.has(userId)) return res.status(429).json({ error: "A scan is already running." });
    const since = (Date.now() - (lastRecon.get(userId) || 0)) / 1000;
    if (since < config.reconCooldownSeconds) {
      return res.status(429).json({ error: `Please wait ${Math.ceil(config.reconCooldownSeconds - since)}s between scans.` });
    }

    const totalCost = runnable.reduce((sum, s) => sum + SOURCES[s].cost, 0);
    const charge = await db.spendCredits(userId, totalCost);
    if (!charge.ok) {
      return res.status(402).json({ error: "Not enough credits", requiredCredits: totalCost, credits: req.dbUser.credits });
    }

    inFlight.add(userId);
    lastRecon.set(userId, Date.now());
    try {
      const settled = await Promise.allSettled(runnable.map((s) => SOURCES[s].run(clean, vector)));

      const findings = [];
      const nodes = new Map([[clean, { id: clean, group: vector, label: clean }]]);
      const edges = [];
      const sourceStatus = {};
      let refund = 0;

      settled.forEach((r, i) => {
        const key = runnable[i];
        if (r.status === "fulfilled") {
          const f = r.value.findings || [];
          const n = r.value.nodes || [];
          findings.push(...f);
          for (const node of n) {
            if (!node?.id) continue;
            if (!nodes.has(node.id)) nodes.set(node.id, node);
            edges.push({ from: clean, to: node.id, source: key });
          }
          sourceStatus[key] = { ok: true, findings: f.length, nodes: n.length, cost: SOURCES[key].cost };
        } else {
          refund += SOURCES[key].cost;
          console.error(`[recon] ${key} failed:`, r.reason?.message);
          sourceStatus[key] = { ok: false, error: r.reason?.message || "Connector failed", refunded: SOURCES[key].cost };
        }
      });

      const remaining = refund ? await db.refundCredits(userId, refund) : charge.remainingCredits;
      await db.touchWatchlistTarget(userId, vector, clean).catch(() => {});

      const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3, INFO: 4 };
      findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

      res.json({
        target: clean,
        vector,
        creditsCharged: totalCost - refund,
        creditsRefunded: refund,
        remainingCredits: remaining,
        sourceStatus,
        findings,
        graph: { nodes: [...nodes.values()], edges },
      });
    } catch (err) {
      await db.refundCredits(userId, totalCost).catch(() => {});
      throw err;
    } finally {
      inFlight.delete(userId);
    }
  })
);

// Local testing only.
if (config.devMode) {
  router.post(
    "/dev/credits",
    wrap(async (req, res) => {
      const amount = Math.min(Math.max(Number(req.body?.amount) || 100, 1), 10000);
      res.json({ credits: await db.addCredits(req.tgUser.id, amount) });
    })
  );
}

export default router;
