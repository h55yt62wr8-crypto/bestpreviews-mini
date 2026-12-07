import net from "node:net";
import { config } from "./config.js";

const UA = "IntelBase-OSINT-MiniApp/1.0";

export const VECTORS = ["email", "domain", "ip", "username"];

/** Normalises and validates a target for a vector. Returns the clean value or null. */
export function normalizeTarget(vector, raw) {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  if (!t || t.length > 254) return null;
  switch (vector) {
    case "email": {
      const v = t.toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[a-z0-9-]{2,}$/i.test(v) ? v : null;
    }
    case "domain": {
      const v = t.toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
      return /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(v) ? v : null;
    }
    case "ip":
      return net.isIP(t) ? t : null;
    case "username":
      return /^[\w.\-]{2,64}$/.test(t.replace(/^@/, "")) ? t.replace(/^@/, "") : null;
    default:
      return null;
  }
}

async function http(url, options = {}, timeoutMs = 10000) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
}

function httpError(name, res) {
  const hints = { 401: "invalid API key", 403: "forbidden (check API key / allowed IPs)", 429: "rate limited, try again shortly" };
  return new Error(`${name} returned HTTP ${res.status}${hints[res.status] ? ` (${hints[res.status]})` : ""}`);
}

// ---------------------------------------------------------------- HIBP
async function runHIBP(target) {
  const res = await http(
    `https://haveibeenpwned.com/api/v3/breachedaccount/${encodeURIComponent(target)}?truncateResponse=false`,
    { headers: { "hibp-api-key": config.hibpKey, "user-agent": UA } }
  );
  if (res.status === 404) return { findings: [], nodes: [] };
  if (!res.ok) throw httpError("HIBP", res);

  const breaches = await res.json();
  return {
    findings: breaches.map((b) => ({
      source: "Have I Been Pwned",
      title: b.Title || b.Name,
      date: b.BreachDate || null,
      detail: Array.isArray(b.DataClasses) ? b.DataClasses.join(", ") : "",
      severity: b.IsSensitive ? "CRITICAL" : (b.DataClasses || []).includes("Passwords") ? "HIGH" : "MEDIUM",
    })),
    nodes: breaches.slice(0, 15).map((b) => ({ id: `breach:${b.Name}`, group: "breach", label: b.Title || b.Name })),
  };
}

// ---------------------------------------------------------- VirusTotal
async function runVirusTotal(target, vector) {
  const kind = vector === "ip" ? "ip_addresses" : "domains";
  const res = await http(`https://www.virustotal.com/api/v3/${kind}/${encodeURIComponent(target)}`, {
    headers: { "x-apikey": config.vtKey },
  });
  if (res.status === 404) return { findings: [], nodes: [] };
  if (!res.ok) throw httpError("VirusTotal", res);

  const { data } = await res.json();
  const a = data?.attributes || {};
  const s = a.last_analysis_stats || {};
  const malicious = s.malicious || 0;
  const suspicious = s.suspicious || 0;
  const parts = [
    `${malicious} malicious / ${suspicious} suspicious / ${s.harmless || 0} harmless engines`,
    a.as_owner ? `AS${a.asn} ${a.as_owner}` : a.asn ? `AS${a.asn}` : null,
    a.country ? `Country: ${a.country}` : null,
    a.registrar ? `Registrar: ${a.registrar}` : null,
    `Reputation: ${a.reputation ?? "n/a"}`,
  ].filter(Boolean);

  const nodes = [];
  if (a.asn) nodes.push({ id: `asn:${a.asn}`, group: "asn", label: `AS${a.asn}${a.as_owner ? ` ${a.as_owner}` : ""}` });
  const cn = a.last_https_certificate?.subject?.CN;
  if (cn) nodes.push({ id: `cert:${cn}`, group: "cert", label: cn });
  for (const r of (a.last_dns_records || []).filter((r) => ["A", "AAAA", "MX", "NS"].includes(r.type)).slice(0, 10)) {
    nodes.push({ id: `dns:${r.type}:${r.value}`, group: "dns", label: `${r.type} ${r.value}` });
  }

  return {
    findings: [
      {
        source: "VirusTotal",
        title: malicious ? "Flagged as malicious" : suspicious ? "Flagged as suspicious" : "No engine detections",
        date: a.last_analysis_date ? new Date(a.last_analysis_date * 1000).toISOString().slice(0, 10) : null,
        detail: parts.join(" · "),
        severity: malicious ? "CRITICAL" : suspicious ? "MEDIUM" : "LOW",
      },
    ],
    nodes,
  };
}

// ----------------------------------------------------------- HackCheck
// API: GET https://api.hackcheck.io/search/{key}/{field}/{query}
// Raw credentials are never returned to the client: we only report which
// kinds of data were exposed in each leak.
async function runHackCheck(target, vector) {
  const url = `https://api.hackcheck.io/search/${encodeURIComponent(config.hackcheckKey)}/${vector}/${encodeURIComponent(target)}?limit=50`;
  const res = await http(url, { headers: { "user-agent": UA } });
  if (res.status === 404) return { findings: [], nodes: [] };
  if (!res.ok) throw httpError("HackCheck", res);

  const payload = await res.json();
  const bySource = new Map();
  for (const row of Array.isArray(payload.results) ? payload.results : []) {
    const name = row.source?.name || "Unknown leak";
    const entry = bySource.get(name) || { date: row.source?.date || null, exposed: new Set(), records: 0 };
    entry.records++;
    if (row.email) entry.exposed.add("email");
    if (row.username) entry.exposed.add("username");
    if (row.password) entry.exposed.add("plaintext password");
    if (row.hash) entry.exposed.add("password hash");
    if (row.full_name) entry.exposed.add("full name");
    if (row.phone_number) entry.exposed.add("phone");
    if (row.ip_address) entry.exposed.add("IP address");
    bySource.set(name, entry);
  }

  const findings = [...bySource].map(([name, e]) => ({
    source: "HackCheck",
    title: name,
    date: e.date || null,
    detail: `${e.records} record(s) · exposed: ${[...e.exposed].join(", ") || "n/a"}`,
    severity: e.exposed.has("plaintext password") ? "CRITICAL" : e.exposed.has("password hash") ? "HIGH" : "MEDIUM",
  }));
  const nodes = [...bySource.keys()].slice(0, 15).map((n) => ({ id: `leak:${n}`, group: "breach", label: n }));
  return { findings, nodes };
}

// ---------------------------------------------------------- SpiderFoot
// Uses the SpiderFoot web UI's JSON endpoints: starts a passive scan, polls it
// for up to SPIDERFOOT_WAIT_SECONDS and returns whatever has been found so far.
const unescapeHtml = (s) =>
  String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");

const SF_RISKY = new Set(["MALICIOUS_IPADDR", "MALICIOUS_INTERNET_NAME", "BLACKLISTED_IPADDR", "VULNERABILITY_CVE_CRITICAL", "VULNERABILITY_CVE_HIGH", "PASSWORD_COMPROMISED", "EMAILADDR_COMPROMISED", "LEAKSITE_CONTENT"]);

async function runSpiderFoot(target, vector) {
  const base = config.spiderfootUrl;
  const scantarget = vector === "username" ? `"${target}"` : target;

  const start = await http(
    `${base}/startscan`,
    {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ scanname: `intelbase ${target}`, scantarget, modulelist: "", typelist: "", usecase: "Passive" }),
    },
    15000
  );
  if (!start.ok) throw httpError("SpiderFoot", start);
  const [status, scanId] = await start.json();
  if (status !== "SUCCESS" || !scanId) throw new Error(`SpiderFoot refused the scan: ${scanId || status}`);

  const deadline = Date.now() + config.spiderfootWaitSeconds * 1000;
  let state = "STARTING";
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000));
    const st = await http(`${base}/scanstatus?id=${encodeURIComponent(scanId)}`).then((r) => r.json()).catch(() => []);
    state = st[5] || state;
    if (["FINISHED", "ABORTED", "ERROR-FAILED"].includes(state)) break;
  }

  const rows = await http(`${base}/scaneventresults?id=${encodeURIComponent(scanId)}&eventType=ALL`, {}, 15000).then((r) => r.json());
  const events = (Array.isArray(rows) ? rows : [])
    .map((r) => ({ data: unescapeHtml(r[1]), module: r[3], type: r[10] }))
    .filter((e) => e.type && e.type !== "ROOT" && e.data && e.data !== target);

  const byType = new Map();
  for (const e of events) {
    if (!byType.has(e.type)) byType.set(e.type, []);
    byType.get(e.type).push(e);
  }

  const findings = [...byType].slice(0, 25).map(([type, list]) => ({
    source: "SpiderFoot",
    title: type.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
    date: null,
    detail: [...new Set(list.map((e) => e.data.slice(0, 120)))].slice(0, 5).join(" · ") + (list.length > 5 ? ` (+${list.length - 5} more)` : ""),
    severity: SF_RISKY.has(type) ? "HIGH" : "INFO",
  }));
  if (state !== "FINISHED") {
    findings.push({ source: "SpiderFoot", title: `Scan ${state.toLowerCase()}`, date: null, detail: `Partial results. Full scan id: ${scanId}`, severity: "INFO" });
  }

  const nodes = events.slice(0, 40).map((e) => ({ id: `${e.type}:${e.data}`, group: e.type.toLowerCase(), label: e.data.slice(0, 60) }));
  return { findings, nodes };
}

// -------------------------------------------------------------- registry
export const SOURCES = {
  hibp: { name: "Have I Been Pwned", cost: 5, vectors: ["email"], run: runHIBP, enabled: () => Boolean(config.hibpKey) },
  virustotal: { name: "VirusTotal", cost: 5, vectors: ["domain", "ip"], run: runVirusTotal, enabled: () => Boolean(config.vtKey) },
  hackcheck: { name: "HackCheck", cost: 10, vectors: ["email", "username", "domain"], run: runHackCheck, enabled: () => Boolean(config.hackcheckKey) },
  spiderfoot: { name: "SpiderFoot (passive)", cost: 15, vectors: ["email", "domain", "ip", "username"], run: runSpiderFoot, enabled: () => Boolean(config.spiderfootUrl) },
};

export function publicSourceList() {
  return Object.entries(SOURCES).map(([id, s]) => ({ id, name: s.name, cost: s.cost, vectors: s.vectors, enabled: s.enabled() }));
}
