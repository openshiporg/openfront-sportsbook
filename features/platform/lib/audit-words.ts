import { accountNumber, betReference } from "../../sportsbook/domain/references";

/** Audit action codes in staff words: "operator.mfa_verified" → "Two-step code verified". */
export function auditActionText(value: unknown) {
  const code = String(value || "");
  if (code === "APPROVED_RESULT_AUTOMATIC") return "Settled from the approved result";
  const words = code.split(".").pop()!.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/\bmfa\b/, "two-step code").replace(/\bkyc\b/, "identity check");
  return words ? words[0].toUpperCase() + words.slice(1) : "—";
}

/** Record types in staff words: "User" → "Staff member", "LedgerAccount" → "Ledger account". */
export function auditTargetType(value: string | null | undefined) {
  if (!value) return "—";
  if (value === "User") return "Staff member";
  if (value === "Wager") return "Bet";
  if (value === "Player") return "Customer";
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase()).replace(/ ([A-Z])/g, (_m, c) => " " + c.toLowerCase());
}

/** A record's reference staff can read: bet and customer numbers, a staff name, else no id at all. */
export function auditTargetReference(type: string | null | undefined, id: string | null | undefined, staffNames: Map<string, string>) {
  if (!id) return "";
  if (staffNames.get(id)) return staffNames.get(id)!;
  if (type === "Wager") return betReference(id);
  if (type === "Player") return accountNumber(id);
  return "";
}

/** Where a target opens on the staff dashboard, when it has a page. */
export function auditTargetHref(type: string | null | undefined, id: string | null | undefined) {
  if (!id) return undefined;
  const paths: Record<string, string> = { Wager: "/dashboard/platform/wagers/", Player: "/dashboard/platform/customers/", Market: "/dashboard/platform/trading/", Event: "/dashboard/platform/catalog/", JournalTransaction: "/dashboard/platform/finance/journals/", User: "/dashboard/users/", Promotion: "/dashboard/platform/promotions/" };
  return type && paths[type] ? `${paths[type]}${id}` : undefined;
}

/** Who did it, in words: a staff name, a customer's account number, "Automatic" for the house services. */
export function auditActorText(id: string | null | undefined, staffNames: Map<string, string>, playerIds: Set<string>) {
  if (!id) return "System";
  if (staffNames.get(id)) return staffNames.get(id)!;
  if (playerIds.has(id)) return `Customer ${accountNumber(id)}`;
  if (/^(sportsbook-worker|house-|system)/.test(id)) return "Automatic";
  return "Former staff member";
}

const reasonWords: Record<string, string> = {
  TOTP: "Two-step code", PASSWORD: "Password", PASSWORD_REGISTRATION: "Signed up with a password", STRAIGHT: "Single bet", PARLAY: "Parlay",
  HOUSE_SLATE: "House schedule", COUNTRY_PERMITTED: "Place is licensed", GEO_REQUIRED: "Location not confirmed", KYC_REQUIRED: "Details not confirmed",
  OPERATOR_POLICY_PASSED: "Age and place rules passed", APPROVED_RESULTS: "Approved results", INSUFFICIENT_FUNDS: "Not enough cash",
  PROVIDER_CONFIRMED: "Confirmed by the payment provider", CUSTOMER_PAYMENT_PREPARED: "Card payment started", PENDING_INDEPENDENT_APPROVAL: "Waiting for a second person",
  GEO_BLOCKED: "Place not licensed", STAKE_LIMIT: "Over the stake limit", PRICE_CHANGED: "Price changed",
};

/** The reason on an audit entry in words: known codes are translated, other CODE_WORDS read as a sentence, free text is kept. */
export function auditReasonText(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return "No reason given";
  if (reasonWords[text]) return reasonWords[text];
  if (/^[A-Z0-9_]+$/.test(text)) { const words = text.replaceAll("_", " ").toLowerCase(); return words[0].toUpperCase() + words.slice(1); }
  return text;
}

/** Where an audit anchor was written, in words; the path itself stays on the record for auditors. */
export function anchorPlaceText(reference: unknown) {
  const text = String(reference ?? "");
  if (!text) return "—";
  if (text.startsWith("file:")) return "Server audit file";
  if (/^s3:|^https?:/.test(text)) return "Off-site audit store";
  return "Recorded";
}
