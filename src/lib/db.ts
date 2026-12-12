import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, isDemo } from "./env";
import type { Tables } from "./types";
import { demoData } from "./demo-seed";

export type Table = keyof Tables;
/** value = equals, array = IN, null = IS NULL */
export type Where<T extends Table> = Partial<{ [K in keyof Tables[T]]: Tables[T][K] | Tables[T][K][] | null }>;
export interface ListOptions<T extends Table> {
  orderBy?: keyof Tables[T] & string;
  desc?: boolean;
  limit?: number;
}

export interface Db {
  list<T extends Table>(table: T, where?: Where<T>, opts?: ListOptions<T>): Promise<Tables[T][]>;
  get<T extends Table>(table: T, where: Where<T>): Promise<Tables[T] | null>;
  /** Number of matching rows, without loading them. */
  count<T extends Table>(table: T, where?: Where<T>): Promise<number>;
  insert<T extends Table>(table: T, rows: Partial<Tables[T]>[]): Promise<Tables[T][]>;
  /** Returns the rows that were changed, which makes it usable as an atomic "claim". */
  update<T extends Table>(table: T, where: Where<T>, patch: Partial<Tables[T]>): Promise<Tables[T][]>;
  remove<T extends Table>(table: T, where: Where<T>): Promise<void>;
}

export class UniqueViolation extends Error {}

/* ---------------------------------------------------------------- Supabase */

/** Filter values travel in the request URL, so long ID lists are sent in batches. */
const BATCH = 150;
function batches(where: Record<string, unknown> = {}): Record<string, unknown>[] {
  const long = Object.entries(where).find(([, v]) => Array.isArray(v) && v.length > BATCH);
  if (!long) return [where];
  const [key, values] = long as [string, unknown[]];
  return Array.from({ length: Math.ceil(values.length / BATCH) }, (_, i) => ({ ...where, [key]: values.slice(i * BATCH, (i + 1) * BATCH) })).flatMap(batches);
}

function supabaseDb(client: SupabaseClient): Db {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filter = (q: any, where: Record<string, unknown> = {}) => {
    for (const [k, val] of Object.entries(where)) {
      if (val === undefined) continue;
      q = Array.isArray(val) ? q.in(k, val) : val === null ? q.is(k, null) : q.eq(k, val);
    }
    return q;
  };
  const fail = (e: { message: string; code?: string } | null) => {
    if (!e) return;
    if (e.code === "23505") throw new UniqueViolation(e.message);
    throw new Error(`Database error: ${e.message}`);
  };
  const one: Db = {
    async list(table, where, opts) {
      const max = opts?.limit ?? 20000;
      const page = async (from: number, withCount: boolean) => {
        let q = filter(client.from(table).select("*", withCount ? { count: "exact" } : undefined), where as Record<string, unknown>);
        if (opts?.orderBy) q = q.order(opts.orderBy, { ascending: !opts.desc });
        // A stable tie-break so pages never overlap. The roles table is keyed by "key" and has no id.
        if (table !== "roles") q = q.order("id");
        q = q.range(from, Math.min(from + 999, max - 1));
        const { data, error, count } = await q;
        fail(error);
        return { rows: (data ?? []) as unknown[], count: count ?? 0 };
      };
      // The first page says how many rows there are, so the rest can be fetched side by side.
      const first = await page(0, true);
      const total = Math.min(first.count, max);
      if (first.rows.length < 1000 || total <= 1000) return first.rows as never;
      const rest = await Promise.all(Array.from({ length: Math.ceil((total - 1000) / 1000) }, (_, i) => page(1000 * (i + 1), false)));
      return [first.rows, ...rest.map((r) => r.rows)].flat() as never;
    },
    async count(table, where) {
      const { count, error } = await filter(client.from(table).select("id", { count: "exact", head: true }), where as Record<string, unknown>);
      fail(error);
      return count ?? 0;
    },
    async get(table, where) {
      const { data, error } = await filter(client.from(table).select("*"), where as Record<string, unknown>).limit(1);
      fail(error);
      return (data?.[0] ?? null) as never;
    },
    async insert(table, rows) {
      if (!rows.length) return [];
      const { data, error } = await client.from(table).insert(rows as never).select("*");
      fail(error);
      return (data ?? []) as never;
    },
    async update(table, where, patch) {
      const { data, error } = await filter(client.from(table).update(patch as never), where as Record<string, unknown>).select("*");
      fail(error);
      return (data ?? []) as never;
    },
    async remove(table, where) {
      const { error } = await filter(client.from(table).delete(), where as Record<string, unknown>);
      fail(error);
    },
  };
  const parts = <T extends Table>(where?: Where<T>) => batches(where as Record<string, unknown>) as Where<T>[];
  return {
    get: one.get,
    insert: one.insert,
    async count(table, where) {
      const split = parts(where);
      return (await Promise.all(split.map((w) => one.count(table, w)))).reduce((a, b) => a + b, 0);
    },
    async list(table, where, opts) {
      const split = parts(where);
      if (split.length === 1) return one.list(table, where, opts);
      const out = (await Promise.all(split.map((w) => one.list(table, w, opts)))).flat();
      const k = opts?.orderBy;
      if (k) out.sort((a, b) => String(a[k] ?? "").localeCompare(String(b[k] ?? "")) * (opts.desc ? -1 : 1));
      return opts?.limit ? out.slice(0, opts.limit) : out;
    },
    async update(table, where, patch) {
      const out = [];
      for (const w of parts(where)) out.push(...(await one.update(table, w, patch)));
      return out;
    },
    async remove(table, where) {
      for (const w of parts(where)) await one.remove(table, w);
    },
  };
}

/* ------------------------------------------------------------------ Memory */

const UNIQUE: Partial<Record<Table, string[][]>> = {
  webhook_events: [["event_key"]],
  messages: [["external_id"]],
  enrollments: [["lead_id", "channel"]],
  suppression: [["kind", "value"]],
  campaigns: [["code"]],
  prospects: [["run_id", "dedupe_key"]],
};

type Row = Record<string, unknown>;

function memoryDb(): Db {
  const g = globalThis as unknown as { __demo?: Record<string, Row[]> };
  const store = () => (g.__demo ??= demoData() as unknown as Record<string, Row[]>);
  const rows = (t: Table) => (store()[t] ??= []);
  const match = (r: Row, where: Record<string, unknown> = {}) =>
    Object.entries(where).every(([k, val]) =>
      val === undefined ? true : Array.isArray(val) ? val.includes(r[k]) : val === null ? r[k] == null : r[k] === val,
    );
  return {
    async list(table, where, opts) {
      let out = rows(table).filter((r) => match(r, where as Row));
      if (opts?.orderBy) {
        const k = opts.orderBy;
        out = [...out].sort((a, b) => String(a[k] ?? "").localeCompare(String(b[k] ?? "")) * (opts.desc ? -1 : 1));
      }
      if (opts?.limit) out = out.slice(0, opts.limit);
      return structuredClone(out) as never;
    },
    async count(table, where) {
      return rows(table).filter((r) => match(r, where as Row)).length;
    },
    async get(table, where) {
      const r = rows(table).find((x) => match(x, where as Row));
      return (r ? structuredClone(r) : null) as never;
    },
    async insert(table, input) {
      const added: Row[] = [];
      for (const row of input as Row[]) {
        for (const key of UNIQUE[table] ?? []) {
          if (key.every((k) => row[k] != null) && rows(table).some((r) => key.every((k) => r[k] === row[k])))
            throw new UniqueViolation(`duplicate ${table}.${key.join("+")}`);
        }
        const full = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row };
        rows(table).push(full);
        added.push(full);
      }
      return structuredClone(added) as never;
    },
    async update(table, where, patch) {
      const hit = rows(table).filter((r) => match(r, where as Row));
      hit.forEach((r) => Object.assign(r, structuredClone(patch)));
      return structuredClone(hit) as never;
    },
    async remove(table, where) {
      store()[table] = rows(table).filter((r) => !match(r, where as Row));
    },
  };
}

/* ----------------------------------------------------------------- Factory */

let cached: Db | null = null;

export function adminClient(): SupabaseClient {
  if (!env.supabaseUrl || !env.supabaseServiceKey)
    throw new Error("Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } });
}

/** Server-only data access. Authorisation happens in the callers (see lib/auth). */
export function db(): Db {
  return (cached ??= isDemo ? memoryDb() : supabaseDb(adminClient()));
}
