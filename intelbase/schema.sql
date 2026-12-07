-- 1. Telegram users and their current credit balance
CREATE TABLE IF NOT EXISTS users (
  telegram_user_id BIGINT PRIMARY KEY,
  username TEXT,
  tier TEXT NOT NULL DEFAULT 'starter',
  credits INTEGER NOT NULL DEFAULT 0 CHECK (credits >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Immutable ledger of Telegram Stars (XTR) payments
CREATE TABLE IF NOT EXISTS star_transactions (
  id BIGSERIAL PRIMARY KEY,
  telegram_payment_charge_id TEXT NOT NULL UNIQUE,
  telegram_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  pack_id TEXT NOT NULL,
  stars_amount INTEGER NOT NULL CHECK (stars_amount > 0),
  credits_granted INTEGER NOT NULL CHECK (credits_granted > 0),
  status TEXT NOT NULL DEFAULT 'paid',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Persistent watchlist targets per user
CREATE TABLE IF NOT EXISTS watchlists (
  id BIGSERIAL PRIMARY KEY,
  telegram_user_id BIGINT NOT NULL REFERENCES users(telegram_user_id) ON DELETE CASCADE,
  vector TEXT NOT NULL,
  target TEXT NOT NULL,
  notes TEXT DEFAULT '',
  alert_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_checked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (telegram_user_id, vector, target)
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user ON watchlists(telegram_user_id);
CREATE INDEX IF NOT EXISTS idx_star_tx_user ON star_transactions(telegram_user_id);
