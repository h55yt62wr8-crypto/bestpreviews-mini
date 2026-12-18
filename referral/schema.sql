-- One personal invite link per subscriber.
CREATE TABLE IF NOT EXISTS links (user_id INTEGER PRIMARY KEY, name TEXT NOT NULL, link TEXT NOT NULL UNIQUE, created INTEGER NOT NULL);
-- One row per person who joined through a link; the first referrer keeps the credit forever.
CREATE TABLE IF NOT EXISTS joins (member_id INTEGER PRIMARY KEY, referrer_id INTEGER NOT NULL, joined INTEGER NOT NULL, left_at INTEGER);
CREATE INDEX IF NOT EXISTS joins_ref ON joins(referrer_id) WHERE left_at IS NULL;
