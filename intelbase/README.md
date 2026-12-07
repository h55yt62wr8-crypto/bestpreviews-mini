# IntelBase: OSINT Telegram Mini App

A Telegram Mini App that checks emails, domains, IPs and usernames for exposure
against breach and threat-intel sources. Users pay for credits with **Telegram Stars**.

- **Backend:** Node 20+, Express, PostgreSQL
- **Frontend:** one static page (`public/index.html`) served by the same server
- **Sources:** Have I Been Pwned, VirusTotal, HackCheck, SpiderFoot (self-hosted, optional).
  A source with no API key is shown as "not configured" and is never charged.

```
src/
  server.js       entry point: static app, /api, /webhook/telegram, /healthz
  config.js       every environment variable
  auth.js         Telegram initData verification (HMAC, timing-safe, expiry)
  db.js           Postgres pool, migrations, credits ledger, watchlist
  connectors.js   OSINT sources, target validation, costs
  routes-api.js   /api/config, /wallet, /stars/invoice, /watchlist, /recon
  telegram.js     Bot API, Stars packs, pre-checkout/payment handling, /start
public/index.html Mini App UI (Recon, Watchlist, Wallet)
schema.sql        tables; applied automatically on startup
```

## Run it (Docker, recommended)

1. **Create the bot.** In @BotFather run `/newbot`, then copy the token.
2. **Configure.**
   ```bash
   cp .env.example .env
   # Fill in TELEGRAM_BOT_TOKEN, PUBLIC_URL, TELEGRAM_WEBHOOK_SECRET (openssl rand -hex 32),
   # POSTGRES_PASSWORD, and whichever source API keys you have.
   ```
3. **Start.**
   ```bash
   docker compose up -d --build
   docker compose logs -f api   # expect "Telegram webhook registered at …"
   ```
4. **Put it behind HTTPS.** Telegram requires HTTPS for both the Mini App and the webhook.
   Point a reverse proxy (Caddy, nginx, Cloudflare Tunnel…) at port `8787`.
   `PUBLIC_URL` must be that HTTPS address.
5. Open the bot in Telegram and send `/start`. The **IntelBase** menu button opens the app.

On startup, if `PUBLIC_URL` is set, the server registers the webhook (with the secret token),
the `/start`, `/paysupport` and `/terms` commands, and the chat menu button. You don't need to do
anything in BotFather beyond creating the bot. Optionally use `/newapp` to get a `t.me/yourbot/app` link.

### With SpiderFoot

SpiderFoot is built from its official GitHub repo (there's no official Docker Hub image).
The first build takes a few minutes.

```bash
SPIDERFOOT_API_URL=http://spiderfoot:5001 docker compose --profile spiderfoot up -d --build
```

SpiderFoot scans run for minutes. The app waits up to `SPIDERFOOT_WAIT_SECONDS` (default 45)
and returns the results found so far, with the scan ID.

## Run it without Docker

```bash
npm install
createdb intelbase                      # needs a local PostgreSQL
cp .env.example .env                    # set DATABASE_URL and the rest
npm run dev                             # node --watch with .env loaded
```

### Local testing in a browser (no Telegram)

Set `DEV_MODE=true` and open `http://localhost:8787/?dev=1`. The `dev` value is a fake
Telegram user ID. The Wallet tab then shows a **"DEV: add 100 free credits"** button, so
you can try scans without paying. **Never enable `DEV_MODE` in production:** it lets
anyone act as any user.

Run the tests with `npm test`.

## API keys

| Source | Vectors | Cost | Key |
|---|---|---|---|
| Have I Been Pwned | email | 5 | https://haveibeenpwned.com/API/Key (paid) |
| VirusTotal | domain, ip | 5 | https://www.virustotal.com/gui/my-apikey (free tier: 4 req/min) |
| HackCheck | email, username, domain | 10 | https://hackcheck.io/profile (**add your server's IP to "Authorized IP Addresses"**) |
| SpiderFoot | all | 15 | self-hosted, no key |

Change costs in `src/connectors.js` (`SOURCES`) and Stars packs in `src/telegram.js` (`PACKS`).

## How billing works

- A scan charges only the sources that are configured **and** support the chosen target type.
- Credits are deducted atomically before the scan. **Any source that fails is refunded
  automatically**, and the UI shows which ones failed.
- Stars payments are written to `star_transactions` keyed by `telegram_payment_charge_id`,
  so a webhook retry never grants credits twice.
- Pre-checkout checks the pack, the amount, the currency (`XTR`) and the buyer.
- `/paysupport` and `/terms` exist because Telegram requires them for bots that sell digital goods.

## Security notes

- Every `/api` call (except `/api/config`) needs valid Mini App `initData` that is no older than
  `INITDATA_MAX_AGE_SECONDS`.
- `/webhook/telegram` rejects requests without the `X-Telegram-Bot-Api-Secret-Token` secret, so
  nobody can post fake payments.
- HackCheck results are summarised: the app reports *which kinds* of data leaked
  (for example "plaintext password", "phone"). Raw passwords and hashes are never sent to the client.
- Scans are rate-limited per user: one at a time, plus `RECON_COOLDOWN_SECONDS` between scans.
- Not exposed publicly: Postgres and SpiderFoot (both stay on the internal Docker network).

## Acceptable use

Breach data is sensitive. The app tells users to check only assets they own or are authorised to
assess, and `/terms` says so too. Before launch, check the terms of each data provider (HIBP and
HackCheck both restrict reselling and some uses) and the privacy law that applies to you (e.g. GDPR).

## Not included yet

- **Watchlist alerts.** Targets are stored, and the Scan button re-runs a check, but there is no
  background job that re-scans and notifies users. `alert_enabled` and `last_checked_at` are ready for one.
- Refunds of Stars (`refundStarPayment`) are not automated; handle `/paysupport` requests manually.
