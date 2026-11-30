import { cache } from "react";

/**
 * Per-request operator display context: persisted CurrencyDefinition exponents and the
 * tenant's configured locale/timezone. getOperatorContext loads it for every platform
 * screen; React's request cache keeps it scoped to the current server render.
 */
type DisplayContext = { locale: string; timeZone: string; exponents: Map<string, number> };
const requestDisplayContext = cache((): DisplayContext => ({ locale: "en-US", timeZone: "UTC", exponents: new Map() }));

function validLocale(locale: string | null | undefined) {
  if (!locale) return null;
  try { return Intl.NumberFormat.supportedLocalesOf([locale]).length ? locale : null; } catch { return null; }
}

function validTimeZone(timeZone: string | null | undefined) {
  if (!timeZone) return null;
  try { new Intl.DateTimeFormat("en-US", { timeZone }); return timeZone; } catch { return null; }
}

export function setDisplayContext(input: { locale?: string | null; timeZone?: string | null; currencies?: { code: string; exponent: number | null }[] }) {
  const context = requestDisplayContext();
  context.locale = validLocale(input.locale) ?? "en-US";
  context.timeZone = validTimeZone(input.timeZone) ?? "UTC";
  context.exponents = new Map((input.currencies ?? []).filter((item) => item.code && Number.isInteger(item.exponent) && Number(item.exponent) >= 0 && Number(item.exponent) <= 18).map((item) => [item.code.toUpperCase(), Number(item.exponent)]));
}

/** The configured IANA zone operator datetime-local inputs and timestamps are expressed in. */
export function displayTimeZone() {
  return requestDisplayContext().timeZone;
}

export function currencyExponent(currency: string | null | undefined) {
  if (!currency) return undefined;
  return requestDisplayContext().exponents.get(currency.toUpperCase());
}

/**
 * Exact minor-unit formatting. The amount is never converted to Number: the integer part
 * is formatted as a BigInt and the fraction digits come from the persisted currency exponent.
 * A missing currency or unknown exponent is shown as raw minor units rather than guessed.
 */
export function money(amountMinor: string | number | bigint | null | undefined, currency?: string | null, exponent?: number | null) {
  if (amountMinor === null || amountMinor === undefined || amountMinor === "") return "—";
  let amount: bigint;
  try { amount = BigInt(amountMinor); } catch { return `${String(amountMinor)} (invalid amount)`; }
  if (!currency) return `${amount} (currency unknown)`;
  const scale = exponent ?? currencyExponent(currency);
  if (scale === undefined || scale === null || !Number.isInteger(scale) || scale < 0) return `${amount} ${currency} (decimal places unknown)`;
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const divisor = 10n ** BigInt(scale);
  const whole = absolute / divisor;
  const fraction = (absolute % divisor).toString().padStart(scale, "0");
  try {
    const parts = new Intl.NumberFormat(requestDisplayContext().locale, { style: "currency", currency, minimumFractionDigits: scale, maximumFractionDigits: scale }).formatToParts(negative ? -(whole || 1n) : whole);
    let integerWritten = false;
    return parts.map((part) => {
      if (part.type === "fraction") return fraction;
      if (part.type === "integer" && whole === 0n) { if (integerWritten) return ""; integerWritten = true; return "0"; }
      return part.value;
    }).join("");
  } catch {
    return `${negative ? "-" : ""}${whole}${scale ? `.${fraction}` : ""} ${currency}`;
  }
}

/** Adds exact minor-unit amounts per currency; never combines different currencies. */
export function sumByCurrency<T>(rows: T[], amount: (row: T) => string | number | bigint | null | undefined, currency: (row: T) => string | null | undefined) {
  const totals = new Map<string, bigint>();
  for (const row of rows) {
    const value = amount(row);
    if (value === null || value === undefined || value === "") continue;
    const code = currency(row) || "";
    totals.set(code, (totals.get(code) ?? 0n) + BigInt(value));
  }
  return totals;
}

/** Renders per-currency totals as separate figures, e.g. "$10.00 · ¥500". */
export function moneyTotals(totals: Map<string, bigint>) {
  if (!totals.size) return "—";
  return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, value]) => money(value, code || null)).join(" · ");
}

export function dateTime(value: Date | string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const context = requestDisplayContext();
  const zone = new Intl.DateTimeFormat(context.locale, { timeZone: context.timeZone, timeZoneName: "short" }).formatToParts(date).find((part) => part.type === "timeZoneName")?.value || context.timeZone;
  return new Intl.DateTimeFormat(context.locale, { dateStyle: "medium", timeStyle: "short", timeZone: context.timeZone }).format(date) + ` ${zone}`;
}

/**
 * Effective-now projection for windowed protections, matching wager acceptance for self-exclusions
 * (status ACTIVE and startsAt <= now < endsAt). Stored status is shown separately by callers.
 */
export function windowState(item: { status?: string | null; startsAt?: Date | string | null; endsAt?: Date | string | null }, now = new Date()) {
  if (item.status !== "ACTIVE") return item.status || "UNKNOWN";
  if (item.startsAt && new Date(item.startsAt) > now) return "SCHEDULED";
  if (item.endsAt && new Date(item.endsAt) <= now) return "ENDED";
  return "EFFECTIVE";
}

export function shortId(value: string) {
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-5)}` : value;
}

export function jsonText(value: unknown) {
  return JSON.stringify(value ?? {}, null, 2);
}

/** House-rule references are stored as `name@version`; staff see the version, not the internal rule key. */
export const ruleVersionText = (value: unknown) => { const match = /@(\d+)$/.exec(String(value || "")); return match ? `House rules v${match[1]}` : String(value || "—"); };

const approvalNames: Record<string, string> = {
  APPROVE_RESULT: "Event result", HOUSE_RULE: "House rule", ROLE_GRANT: "Role grant", ROLE_REVOKE: "Role removal", ROLE_DEFINITION: "New role", OPERATOR_ADMISSION: "New staff member",
  LEGAL_ENTITY: "Legal entity", JURISDICTION_ACTIVATION: "Jurisdiction", FULL_RESETTLEMENT: "Settlement correction", RESETTLE_WAGER: "Settlement correction", CASHOUT_CORRECTION: "Cash-out correction",
  WEBHOOK_ENDPOINT: "Webhook endpoint", TENANT_CURRENCY: "Currency", TAX_RULE: "Tax rule", SETTING_CHANGE: "Setting change", RETENTION_EXECUTION: "Data retention run", DATA_EXPORT: "Data export", OPERATOR_BRAND: "Brand",
  LEDGER_ADJUSTMENT: "Wallet adjustment", FEATURE_FLAG: "Feature switch", DISPUTE_RESOLUTION: "Dispute resolution", CORRELATION_RULE: "Related-bets rule", BRAND_LOCALE: "Brand language", ACTIVATE_PROMOTION: "Promotion",
};
/** Approval actions are stored as `KIND:reference…`; staff read the kind in plain words. */
export const approvalTitle = (action: unknown) => { const kind = String(action || "").split(":")[0]; const text = kind.replaceAll("_", " ").toLowerCase(); return approvalNames[kind] || (text ? text[0].toUpperCase() + text.slice(1) : "Request"); };

/** A stored code such as PARTIALLY_CASHED_OUT as sentence-case words. */
export const statusText = (value: unknown) => { const text = String(value || "unknown").replaceAll("_", " ").toLowerCase(); return text[0].toUpperCase() + text.slice(1); };

const providerUses: Record<string, string> = { sports: "Fixtures and odds", results: "Results", kyc: "Identity checks", aml: "Money-laundering screening", geo: "Location checks", payments: "Payments", messaging: "Messages", analytics: "Analytics", tax: "Tax", reporting: "Reports", risk: "Risk", responsible_gaming: "Safer play" };
/** What a provider connection is used for, in words (stored as `{ kind }` or a map of capability flags). */
export function providerUse(capabilities: unknown): string {
  if (!capabilities || typeof capabilities !== "object") return "Not recorded";
  const record = capabilities as Record<string, unknown>;
  const keys = typeof record.kind === "string" ? [record.kind] : Object.keys(record).filter((key) => record[key]);
  return keys.map((key) => providerUses[key.toLowerCase()] ?? statusText(key)).join(", ") || "Not recorded";
}

/** A moment as a `datetime-local` field value in the operator's time zone (the server reads it back in the same zone). */
export function localInputValue(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: displayTimeZone(), hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(value);
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

/** Ledger account keys in staff words ("PLAYER_CASH" → "Player cash"). */
const ledgerAccountNames: Record<string, string> = {
  PLAYER_CASH: "Player cash", PLAYER_BONUS: "Player bonus funds", WAGERS_PENDING: "Stakes on open bets", WINNINGS_EXPENSE: "Winnings paid",
  GAMING_REVENUE: "Gaming revenue", PAYMENT_CLEARING: "Payments in transit", BONUS_EXPENSE: "Bonus cost", CHARGEBACK_LOSS: "Chargeback losses",
  TAX_EXPENSE: "Tax cost", TAX_PAYABLE: "Tax owed",
};
export const ledgerAccountName = (key: unknown) => ledgerAccountNames[String(key || "")] ?? statusText(key);

/** Journal types in staff words ("WAGER_SETTLEMENT" → "Bet settlement"). */
const journalTypeNames: Record<string, string> = {
  WAGER_STAKE: "Bet stake", WAGER_SETTLEMENT: "Bet settlement", CASH_OUT: "Cash-out", DEPOSIT: "Deposit", WITHDRAWAL: "Withdrawal",
  CHARGEBACK: "Chargeback", LEDGER_ADJUSTMENT: "Ledger adjustment", DISPUTE_ADJUSTMENT: "Dispute adjustment", MONETARY_ADJUSTMENT: "Adjustment",
  TAX_ASSESSMENT: "Tax assessment", REVERSE: "Reversal",
};
export const journalTypeName = (type: unknown) => journalTypeNames[String(type || "")] ?? statusText(type);

/** Credit/debit and similar codes as a word. */
export const sideName = (side: unknown) => (String(side) === "DEBIT" ? "Debit" : String(side) === "CREDIT" ? "Credit" : statusText(side));

/** A browser user-agent as "Safari on iPhone" / "Chrome on Mac"; anything unrecognised stays a short label. */
export function deviceName(userAgent: unknown) {
  const ua = String(userAgent || "");
  if (!ua) return "Unnamed device";
  if (!/Mozilla|AppleWebKit|Gecko|Chrome|Safari/.test(ua)) return ua.length > 40 ? `${ua.slice(0, 40)}…` : ua;
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /OPR\//.test(ua) ? "Opera" : /Chrome\/|CriOS\//.test(ua) ? (/HeadlessChrome/.test(ua) ? "Chrome (automated)" : "Chrome") : /Safari\//.test(ua) ? "Safari" : "Browser";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return system ? `${browser} on ${system}` : browser;
}

/** Verification check reasons and evidence in staff words. */
const checkReasons: Record<string, string> = { AGE_POLICY_PASSED: "Age check passed", AGE_POLICY_FAILED: "Age check failed", DECLARED: "Declared by the customer" };
export const checkReasonText = (code: unknown) => checkReasons[String(code || "")] ?? statusText(code);
export const verificationTypeText = (type: unknown) => ({ KYC: "Identity", AGE: "Age", ADDRESS: "Address" } as Record<string, string>)[String(type || "")] ?? statusText(type);
export function evidenceText(reference: unknown) {
  const text = String(reference || "");
  if (!text) return "No reference";
  if (/^kyc:/.test(text)) return "Details declared by the customer";
  return text;
}

/** A connection's config reference ("stripe:test", "house:geo", "manual:retail-cage") as plain words; provider key modes are not shown. */
export function connectionText(reference: unknown) {
  const [provider = "", name = ""] = String(reference || "").split(":");
  if (!provider) return "—";
  if (provider === "house") return "Built in";
  if (!name || /^(test|live|prod|production|sandbox)$/i.test(name)) return "Main account";
  return statusText(name.replaceAll("-", "_"));
}

/** Setting keys in staff words ("maxStakeMinor" → "Most one bet can stake"). */
const settingNames: Record<string, string> = { currency: "Wallet currency", currencyExponent: "Currency decimal places", houseRules: "Bet types and features allowed", liveDelayMs: "Live bet delay (milliseconds)", maxPayoutMinor: "Most one bet can return", maxStakeMinor: "Most one bet can stake", minimumAge: "Minimum customer age", priceChangeConsent: "Price-change choices on the slip", wagerStructures: "Bet types allowed" };
export const settingName = (key: unknown) => settingNames[String(key)] || String(key || "Unknown").replace(/Minor$|Ms$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

/** A plain setting value in words: code lists and codes become words, booleans On/Off; objects stay as JSON. */
export function plainValue(raw: unknown): string {
  const word = (item: unknown) => /^[A-Z][A-Z0-9_]+$/.test(String(item)) ? statusText(item) : String(item);
  if (Array.isArray(raw) && raw.every((item) => typeof item === "string" || typeof item === "number")) return raw.length ? raw.map(word).join(", ") : "None";
  if (typeof raw === "boolean") return raw ? "On" : "Off";
  if (typeof raw === "string" || typeof raw === "number") return word(raw);
  return jsonText(raw);
}
