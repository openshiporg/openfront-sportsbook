import { keystoneClient, type KeystoneResponse } from "@/features/dashboard/lib/keystoneClient";

/**
 * Operator reads go through the Keystone GraphQL API with the caller's session, so
 * list operation access, tenant filters and field/relationship access apply exactly
 * as they do for any other client. A related record the operator may not read
 * resolves to null and a denied count is 0 — screens show that, they never work
 * around it with a direct database read.
 */
export function platformRead<T>(query: string, variables: Record<string, unknown> = {}): Promise<KeystoneResponse<T>> {
  return keystoneClient<T>(query, variables);
}

/**
 * One aliased selection per id (`p0: field(where: … $p0 …)`), for per-row counts and
 * latest-row lookups across one-sided relationships that GraphQL can't nest.
 */
export function perIdSelections(ids: string[], prefix: string, selection: (variable: string) => string) {
  return {
    declarations: ids.map((_, index) => `$${prefix}${index}: ID!`).join(" "),
    selections: ids.map((_, index) => `${prefix}${index}: ${selection(`$${prefix}${index}`)}`).join("\n"),
    variables: Object.fromEntries(ids.map((id, index) => [`${prefix}${index}`, id])) as Record<string, string>,
  };
}

/** Aliases per request, kept under the /api/graphql guard's limit (MAX_GRAPHQL_QUERY_ALIASES = 100). */
const PER_ID_ALIASES_PER_REQUEST = 90;

/**
 * Per-row counts for a page of ids: one aliased selection per id and field (`k0`, `a0`, … keyed by the row's
 * index on the page), sent in as many requests as needed to stay under the alias limit. A 50-row page with three
 * counts per row is 150 aliases; sent as one query the guard refused it and the whole list failed to load.
 */
export async function readPerIdCounts(name: string, ids: string[], fields: Array<[prefix: string, selection: (variable: string) => string]>): Promise<KeystoneResponse<Record<string, number>>> {
  const data: Record<string, number> = {};
  if (!ids.length || !fields.length) return { success: true, data };
  const rowsPerRequest = Math.max(1, Math.floor(PER_ID_ALIASES_PER_REQUEST / fields.length));
  for (let start = 0; start < ids.length; start += rowsPerRequest) {
    const rows = ids.slice(start, start + rowsPerRequest).map((id, offset) => ({ id, index: start + offset }));
    const declarations: string[] = [], selections: string[] = [], variables: Record<string, string> = {};
    for (const [prefix, selection] of fields) for (const row of rows) {
      const key = `${prefix}${row.index}`;
      declarations.push(`$${key}: ID!`); selections.push(`${key}: ${selection(`$${key}`)}`); variables[key] = row.id;
    }
    const batch = await platformRead<Record<string, number>>(`query ${name}(${declarations.join(" ")}) {\n${selections.join("\n")}\n}`, variables);
    if (!batch.success) return batch;
    Object.assign(data, batch.data);
  }
  return { success: true, data };
}

/** The aliased value for row `index` from a readPerIdCounts (or perIdSelections) query. */
export function perIdValue<T>(data: Record<string, unknown> | null | undefined, prefix: string, index: number): T | undefined {
  return data?.[`${prefix}${index}`] as T | undefined;
}

/** Trimmed `?q=` search text (bounded) or undefined. */
export function searchFrom(params: Record<string, string | string[] | undefined>, key = "q") {
  const raw = params[key];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return value ? value.slice(0, 120) : undefined;
}
