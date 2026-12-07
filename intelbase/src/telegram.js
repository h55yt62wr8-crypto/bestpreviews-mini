import crypto from "node:crypto";
import { config } from "./config.js";
import { grantCreditsFromStars } from "./db.js";

export const PACKS = {
  pack_100: { title: "100 Recon Credits", stars: 250, credits: 100 },
  pack_500: { title: "600 Recon Credits (500 + 20% bonus)", stars: 1000, credits: 600 },
  pack_2000: { title: "2,000 Recon Credits", stars: 3500, credits: 2000 },
};

export async function tgCall(method, body = {}) {
  if (!config.botToken) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
  let res;
  try {
    res = await fetch(`https://api.telegram.org/bot${config.botToken}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    throw Object.assign(new Error(`Telegram ${method} unreachable: ${err.cause?.code || err.message}`), { telegram: true });
  }
  const json = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
  if (!json.ok) throw Object.assign(new Error(`Telegram ${method} failed: ${json.description || res.status}`), { telegram: true });
  return json.result;
}

export async function createStarsInvoice(userId, packId) {
  const pack = PACKS[packId];
  if (!pack) return null;
  const invoiceUrl = await tgCall("createInvoiceLink", {
    title: pack.title,
    description: `Adds ${pack.credits} OSINT lookup credits to your IntelBase account.`,
    payload: JSON.stringify({ uid: userId, pack: packId, n: crypto.randomBytes(6).toString("hex") }),
    currency: "XTR",
    prices: [{ label: pack.title, amount: pack.stars }],
  });
  return { invoiceUrl, ...pack };
}

const parse = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
};

function webAppButton(text = "Open IntelBase") {
  return config.publicUrl ? { inline_keyboard: [[{ text, web_app: { url: `${config.publicUrl}/` } }]] } : undefined;
}

async function handleCommand(msg) {
  const cmd = (msg.text || "").split(/[\s@]/)[0].toLowerCase();
  const chat_id = msg.chat.id;

  if (cmd === "/start") {
    return tgCall("sendMessage", {
      chat_id,
      text:
        "🛰 IntelBase — OSINT exposure checks inside Telegram.\n\n" +
        "Check your own email, domain, IP or username against breach and threat-intel sources. " +
        "Buy credits with Telegram Stars; each source costs a few credits.\n\n" +
        "Only investigate assets you own or are authorised to assess.",
      reply_markup: webAppButton(),
    });
  }
  if (cmd === "/paysupport") {
    return tgCall("sendMessage", {
      chat_id,
      text:
        "Payment support: describe the problem and include the date of your purchase." +
        (config.supportContact ? `\nContact: ${config.supportContact}` : "") +
        "\nCredits for failed lookups are refunded automatically.",
    });
  }
  if (cmd === "/terms") {
    return tgCall("sendMessage", {
      chat_id,
      text:
        "Terms: credits are a digital good delivered instantly and are non-transferable. " +
        "You may only look up assets you own or are authorised to assess. " +
        "Abuse (stalking, harassment, unauthorised targeting) leads to a ban without refund.",
    });
  }
}

/** Processes one Telegram update delivered to the webhook. */
export async function handleTelegramUpdate(update) {
  if (update.pre_checkout_query) {
    const q = update.pre_checkout_query;
    const payload = parse(q.invoice_payload);
    const pack = PACKS[payload.pack];
    const ok = Boolean(pack) && q.currency === "XTR" && q.total_amount === pack.stars && payload.uid === q.from.id;
    return tgCall("answerPreCheckoutQuery", {
      pre_checkout_query_id: q.id,
      ok,
      ...(ok ? {} : { error_message: "This credit pack is no longer available. Please reopen the app and try again." }),
    });
  }

  const msg = update.message;
  if (msg?.successful_payment) {
    const sp = msg.successful_payment;
    const payload = parse(sp.invoice_payload);
    const pack = PACKS[payload.pack];
    const userId = msg.from?.id;

    if (!pack || sp.currency !== "XTR" || !userId) {
      console.error("Unrecognised successful_payment, needs manual review:", JSON.stringify(sp));
      return;
    }
    // Telegram already charged the user, so grant whatever pack the payload names,
    // but log anything unexpected for manual review.
    if (sp.total_amount !== pack.stars || payload.uid !== userId) {
      console.warn("successful_payment mismatch (granted anyway):", JSON.stringify({ sp, userId }));
    }
    const result = await grantCreditsFromStars({
      chargeId: sp.telegram_payment_charge_id,
      telegramUserId: userId,
      username: msg.from?.username || null,
      packId: payload.pack,
      starsAmount: sp.total_amount,
      creditsGranted: pack.credits,
    });
    if (!result.alreadyProcessed) {
      await tgCall("sendMessage", {
        chat_id: msg.chat.id,
        text: `✅ ${pack.credits} credits added. Balance: ${result.credits} credits.`,
        reply_markup: webAppButton("Back to IntelBase"),
      }).catch((e) => console.error(e.message));
    }
    return;
  }

  if (msg?.text?.startsWith("/")) return handleCommand(msg);
}

/** Registers the webhook, commands and the chat menu button. Called on startup when PUBLIC_URL is set. */
export async function registerBot() {
  await tgCall("setWebhook", {
    url: `${config.publicUrl}/webhook/telegram`,
    secret_token: config.webhookSecret,
    allowed_updates: ["message", "pre_checkout_query"],
    drop_pending_updates: false,
  });
  await tgCall("setMyCommands", {
    commands: [
      { command: "start", description: "Open IntelBase" },
      { command: "paysupport", description: "Help with a payment" },
      { command: "terms", description: "Terms of use" },
    ],
  });
  await tgCall("setChatMenuButton", {
    menu_button: { type: "web_app", text: "IntelBase", web_app: { url: `${config.publicUrl}/` } },
  });
}
