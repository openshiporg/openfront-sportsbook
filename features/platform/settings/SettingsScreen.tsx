import { MutationForm } from "../components/MutationForm";
import { OperatorShell, TenantRequired } from "../components/OperatorShell";
import { StatusDot } from "../components/kit";
import { MetricGrid, RecordList, StatusBadge } from "../components/WorkflowUI";
import { dateTime, jsonText, money, shortId, statusText } from "../lib/format";
import { resolveTenantCurrency } from "@/features/sportsbook/customer/currency";
import { getOperatorContext, notFoundWhenForbidden, platformPrisma as prisma } from "../lib/operator";
import { loadConfigValues } from "../configuration/effectiveConfig";
import { getStoreSettings } from "../store-settings/actions";
import { StoreSettingsPageClient } from "../store-settings/screens/StoreSettingsPageClient";

const requestMutation = `mutation RequestSetting($key:String!,$value:String!,$reason:String!){requestSettingChange(key:$key,value:$value,reason:$reason)}`;
const applyMutation = `mutation ApplySetting($approvalId:ID!,$key:String!,$value:String!){applyApprovedSetting(approvalId:$approvalId,key:$key,value:$value)}`;
// Setting keys are stored in code form; staff read them in plain words.
const settingNames: Record<string, string> = { currency: "Wallet currency", currencyExponent: "Currency decimal places", houseRules: "Bet types and features allowed", liveDelayMs: "Live bet delay (milliseconds)", maxPayoutMinor: "Most one bet can return", maxStakeMinor: "Most one bet can stake", minimumAge: "Minimum customer age", priceChangeConsent: "Price-change choices on the slip", wagerStructures: "Bet types allowed" };
const settingName = (key: unknown) => settingNames[String(key)] || String(key || "Unknown").replace(/Minor$|Ms$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const valueTypeNames: Record<string, string> = { MONEY: "money", INTEGER: "whole number", STRING: "text", BOOLEAN: "yes / no", JSON: "list" };
const proposal = (action: string) => { const [, key = "Unknown", encoded = ""] = action.split(":"); let value = ""; try { value = Buffer.from(encoded, "base64url").toString(); } catch {} return { key, value }; };

export async function SettingsScreen() {
  const operator = await getOperatorContext("canManageSportsbook");
  if (!operator) await notFoundWhenForbidden();
  if (!operator) return <OperatorShell active="Settings" eyebrow="Operator configuration" title="Settings"><TenantRequired /></OperatorShell>;
  const [settings, jurisdictions, approvals, definitions] = await Promise.all([
    loadConfigValues(prisma, operator.tenantId),
    prisma.operatorJurisdiction.findMany({ where: { tenantId: operator.tenantId }, include: { jurisdiction: true } }),
    prisma.approvalRequest.findMany({ where: { tenantId: operator.tenantId, action: { startsWith: "SETTING_CHANGE:" } }, orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.configDefinition.findMany({ where: { tenantId: operator.tenantId, secret: false }, orderBy: { key: "asc" } }),
  ]);
  const current = settings.effective;
  const currency = await resolveTenantCurrency(prisma, operator.tenantId).catch(() => null);
  // MONEY settings read as currency; JSON shows a key summary with the full document on expand (never cut mid-key).
  const settingValue = (setting: any) => {
    const raw = setting.value;
    if (setting.valueType === "MONEY") return <span className="tabular-nums ">{money(typeof raw === "string" || typeof raw === "number" ? raw : String(raw ?? ""), currency?.code, currency?.exponent)}</span>;
    if (Array.isArray(raw) && raw.every((item) => typeof item === "string" || typeof item === "number")) return <span>{raw.length ? raw.map((item) => /^[A-Z][A-Z0-9_]+$/.test(String(item)) ? statusText(item) : String(item)).join(", ") : "None"}</span>;
    if (typeof raw === "boolean") return <span>{raw ? "On" : "Off"}</span>;
    if (typeof raw === "string" && /^[A-Z][A-Z0-9_]+$/.test(raw)) return <span>{statusText(raw)}</span>;
    if (raw !== null && typeof raw === "object") {
      const keys = Array.isArray(raw) ? `${raw.length} item${raw.length === 1 ? "" : "s"}` : Object.keys(raw).slice(0, 4).join(", ") + (Object.keys(raw).length > 4 ? ` +${Object.keys(raw).length - 4}` : "");
      return <details className="min-w-0"><summary className="cursor-pointer tabular-nums text-xs">{keys || "{}"}</summary><pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted/60 p-2 tabular-nums text-xs">{jsonText(raw)}</pre></details>;
    }
    return <code className="break-all tabular-nums text-xs">{String(raw ?? "—")}</code>;
  };
  // Only declared, tenant-scoped, non-secret definitions can be changed; the API re-validates type and scope.
  const changeable = definitions.filter((definition: any) => Array.isArray(definition.allowedScopes) && definition.allowedScopes.includes("TENANT"));
  const applicable = approvals.filter((approval: any) => approval.status === "APPROVED" && !approval.consumedAt && approval.expiresAt && new Date(approval.expiresAt) > new Date());
  const storefront = await getStoreSettings();
  const pendingCount = approvals.filter((item: any) => item.status === "PENDING").length;
  const brandReady = storefront.success && Boolean(storefront.data);
  return <OperatorShell active="Settings" eyebrow="Operator configuration" title="Settings" tone={!brandReady ? "wait" : applicable.length > 0 ? "info" : pendingCount > 0 ? "wait" : "ok"} meta={`${current.length} in force · ${pendingCount} pending · ${applicable.length} ready to apply`} tenantName={operator.tenantName}>
    <section id="storefront-branding" aria-labelledby="storefront-branding-title" className="space-y-3"><h2 id="storefront-branding-title" className="text-sm font-semibold"><StatusDot tone={brandReady ? "ok" : "wait"} />Storefront brand</h2><StoreSettingsPageClient initialData={storefront.success ? storefront.data : null} initialError={storefront.success ? null : storefront.error} /></section>
    {applicable.length > 0 ? <section aria-labelledby="ready-settings" className="space-y-3"><h2 id="ready-settings" className="text-sm font-semibold"><StatusDot tone="info" />Ready to apply<span className="ml-2 tabular-nums text-xs font-normal  text-muted-foreground">{applicable.length}</span></h2><div className="grid gap-3 lg:grid-cols-2">{applicable.map((approval: any) => { const item = proposal(approval.action); return <MutationForm key={approval.id} compact title={`${item.key} · ${shortId(approval.id)}`} description={`Expires ${dateTime(approval.expiresAt)}`} mutation={applyMutation} fields={[{ name: "approvalId", label: "Approval", type: "hidden", defaultValue: approval.id }, { name: "key", label: "Key", type: "hidden", defaultValue: item.key }, { name: "value", label: "Exact approved value", type: "textarea", defaultValue: item.value }]} submitLabel="Apply approved version" successMessage="Approved setting version applied." disabledReason={operator.capabilities.canManageSportsbook ? undefined : "Your role cannot manage settings."} />; })}</div></section> : null}
    <MetricGrid items={[{ label: "In force", value: current.length }, { label: "Other versions", value: settings.scheduled.length + settings.history.length, detail: `${settings.scheduled.length} scheduled` }, { label: "Jurisdictions", value: jurisdictions.length }, { label: "Pending", value: pendingCount, tone: pendingCount > 0 ? "wait" : "ok" }]} />
    <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:items-start">
      <MutationForm title="Request change" mutation={requestMutation} fields={[{ name: "key", label: "Setting", type: "select", options: changeable.map((definition: any) => ({ label: `${settingName(definition.key)} (${valueTypeNames[definition.valueType] || String(definition.valueType).toLowerCase()})`, value: definition.key })) }, { name: "value", label: "Value", type: "textarea", placeholder: currency ? `For money, type cents: 1000 means ${money("1000", currency.code, currency.exponent)}. For yes / no, type true or false.` : "For money, type cents. For yes / no, type true or false." }, { name: "reason", label: "Change reason", type: "textarea", placeholder: "Why this change is needed" }]} submitLabel="Request dual approval" successMessage="Setting change approval requested." disabledReason={operator.capabilities.canManageSportsbook ? undefined : "Your role cannot manage settings."} />
      <RecordList title="Change requests" columns={["Request", "Setting", "Actors", "State"]} rows={approvals.map((approval: any) => ({ id: approval.id, status: approval.status, cells: [<span key="id" className="tabular-nums">{shortId(approval.id)}</span>, <span key="key">{settingName(proposal(approval.action).key)}</span>, `requester ${shortId(approval.requesterId)}${approval.approverId ? ` · approver ${shortId(approval.approverId)}` : ""}`, <StatusBadge key="state" value={approval.status} />] }))} emptyTitle="No setting approvals" />
    </div>
    <RecordList title="In force" columns={["Setting", "Value", "Kind", "In force since"]} rows={current.map((setting: any) => ({ id: setting.id, cells: [<span key="key">{settingName(setting.key)}</span>, <span key="value">{settingValue(setting)}</span>, valueTypeNames[setting.valueType] || String(setting.valueType).toLowerCase(), dateTime(setting.effectiveFrom)] }))} emptyTitle="No current settings" />
    <RecordList title="Jurisdictions" columns={["Jurisdiction", "Regulator", "Licence", "State"]} rows={jurisdictions.map((item: any) => ({ id: item.id, status: item.status, cells: [item.jurisdiction?.code || shortId(item.jurisdictionId || "Unknown"), !item.jurisdiction?.authority || item.jurisdiction.authority === "UNCONFIGURED" ? "Not recorded" : item.jurisdiction.authority, !item.licenseReference || item.licenseReference === "EXTERNAL-GATE" ? "Not recorded" : item.licenseReference, <StatusBadge key="state" value={item.status} />] }))} emptyTitle="No jurisdiction assignment" />
  </OperatorShell>;
}
