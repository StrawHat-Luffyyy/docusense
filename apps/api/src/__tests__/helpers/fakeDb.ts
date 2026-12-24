/**
 * A tiny in-memory stand-in for the Prisma client. It enforces the unique
 * constraints of the schema, so collision and race tests run the real code.
 */
import { randomUUID } from "crypto";

type Row = Record<string, any>;

const UNIQUE: Record<string, string[][]> = {
  user: [["id"], ["email"]],
  organization: [["id"], ["clerkOrgId"], ["slug"]],
  organizationMember: [["id"], ["userId", "organizationId"]],
  document: [["id"], ["sharingToken"]],
  documentChunk: [["id"]],
  tenantUsage: [["id"], ["tenantId"]],
  userUsage: [["userId"]],
  conversation: [["id"]],
  message: [["id"]],
};

const DEFAULTS: Record<string, Row> = {
  document: {
    status: "PENDING",
    isPublic: false,
    sharingToken: null,
    sharedAt: null,
    shareIncludesFile: false,
    pageCount: null,
    chunkCount: null,
    processingError: null,
    indexedAt: null,
    countedAt: null,
  },
  tenantUsage: {
    queryCount: 0,
    documentCount: 0,
    processedCount: 0,
    periodStart: new Date(),
  },
  userUsage: { queryCount: 0, periodStart: new Date() },
  conversation: { documentIds: [] },
  message: { citations: null },
};

const prismaError = (code: string) =>
  Object.assign(new Error(`Prisma error ${code}`), { code });

export function createFakeDb() {
  const tables: Record<string, Row[]> = {};
  for (const name of Object.keys(UNIQUE)) tables[name] = [];

  const matches = (row: Row, where: Row = {}): boolean =>
    Object.entries(where).every(([key, want]) => {
      if (want === undefined) return true;
      if (key === "userId_organizationId") return matches(row, want);
      if (["organization", "document", "conversation"].includes(key)) {
        const parent = tables[key].find((r) => r.id === row[`${key}Id`]);
        return !!parent && matches(parent, want);
      }
      const value = row[key];
      if (want === null || typeof want !== "object") return value === want;
      if ("in" in want) return want.in.includes(value);
      if ("not" in want) return value !== want.not;
      if ("gt" in want) return value > want.gt;
      if ("gte" in want) return value >= want.gte;
      if ("lt" in want) return value < want.lt;
      throw new Error(`fakeDb: unsupported filter on ${key}`);
    });

  const checkUnique = (name: string, next: Row, self?: Row) => {
    for (const fields of UNIQUE[name]) {
      if (fields.some((f) => next[f] == null)) continue;
      if (
        tables[name].some(
          (r) => r !== self && fields.every((f) => r[f] === next[f]),
        )
      ) {
        throw prismaError("P2002");
      }
    }
  };

  const write = (name: string, row: Row, data: Row) => {
    const next = { ...row };
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      if (value?.increment) next[key] += value.increment;
      else if (value?.decrement) next[key] -= value.decrement;
      else next[key] = value;
    }
    checkUnique(name, next, row);
    return Object.assign(row, next);
  };

  const remove = (name: string, where: Row) => {
    const gone = tables[name].filter((r) => matches(r, where));
    tables[name] = tables[name].filter((r) => !gone.includes(r));
    for (const { id } of gone) {
      if (name === "organization") {
        remove("document", { organizationId: id });
        remove("organizationMember", { organizationId: id });
        remove("conversation", { organizationId: id });
      }
      if (name === "user") {
        remove("organizationMember", { userId: id });
        remove("conversation", { userId: id });
        remove("userUsage", { userId: id });
      }
      if (name === "conversation") remove("message", { conversationId: id });
      if (name === "document") remove("documentChunk", { documentId: id });
    }
    return { count: gone.length };
  };

  const pick = (row: Row | undefined, select?: Row, include?: Row): any => {
    if (!row) return null;
    if (include) return { ...row, ...pick(row, include) };
    if (!select) return { ...row };
    const out: Row = {};
    for (const [key, value] of Object.entries(select)) {
      out[key] =
        value === true
          ? row[key]
          : pick(
              tables[key].find((r) => r.id === row[`${key}Id`]),
              value.select,
            );
    }
    return out;
  };

  /** Only `{ field: "asc" | "desc" }`. Rows without the field keep their order. */
  const sorted = (rows: Row[], orderBy: Row = {}) => {
    const [[field, direction] = []] = Object.entries(orderBy);
    if (!field) return rows;
    const sign = direction === "desc" ? -1 : 1;
    return [...rows].sort((a, b) => sign * (a[field] - b[field] || 0));
  };

  const model = (name: string) => {
    const create = async ({ data }: Row) => {
      const row = { id: randomUUID(), ...DEFAULTS[name], ...data };
      checkUnique(name, row);
      tables[name].push(row);
      return { ...row };
    };
    const update = async ({ where, data, select }: Row) => {
      const row = tables[name].find((r) => matches(r, where));
      if (!row) throw prismaError("P2025");
      return pick(write(name, row, data), select);
    };
    return {
      create,
      update,
      findUnique: async ({ where, select }: Row) =>
        pick(
          tables[name].find((r) => matches(r, where)),
          select,
        ),
      findFirst: async ({ where, select }: Row = {}) =>
        pick(
          tables[name].find((r) => matches(r, where)),
          select,
        ),
      findMany: async ({ where, select, include, orderBy, take }: Row = {}) =>
        sorted(
          tables[name].filter((r) => matches(r, where)),
          orderBy,
        )
          .slice(0, take)
          .map((r) => pick(r, select, include)),
      createMany: async ({ data, skipDuplicates }: Row) => {
        let count = 0;
        for (const row of data) {
          try {
            await create({ data: row });
            count++;
          } catch (error) {
            if (!skipDuplicates) throw error;
          }
        }
        return { count };
      },
      count: async ({ where }: Row = {}) =>
        tables[name].filter((r) => matches(r, where)).length,
      aggregate: async ({ where, _sum }: Row) => {
        const rows = tables[name].filter((r) => matches(r, where));
        const sum = (field: string) =>
          rows.reduce((total, r) => total + (r[field] ?? 0), 0);
        return {
          _sum: Object.fromEntries(Object.keys(_sum).map((f) => [f, sum(f)])),
        };
      },
      /** Only by one field, and only the number of rows */
      groupBy: async ({ by: [field], where }: Row) => {
        const rows = tables[name].filter((r) => matches(r, where));
        return [...new Set(rows.map((r) => r[field]))].map((value) => ({
          [field]: value,
          _count: { _all: rows.filter((r) => r[field] === value).length },
        }));
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = tables[name].filter((r) => matches(r, where));
        rows.forEach((r) => write(name, r, data));
        return { count: rows.length };
      },
      deleteMany: async ({ where }: Row) => remove(name, where),
      upsert: async ({ where, update: data, create: fresh }: Row) =>
        tables[name].some((r) => matches(r, where))
          ? update({ where, data })
          : create({ data: fresh }),
    };
  };

  const db: any = {
    /** Undoes everything on an error, also what ran in parallel meanwhile. */
    $transaction: async (work: any) => {
      if (typeof work !== "function") return Promise.all(work);
      const before = structuredClone(tables);
      try {
        return await work(db);
      } catch (error) {
        Object.assign(tables, before);
        throw error;
      }
    },
  };
  for (const name of Object.keys(UNIQUE)) db[name] = model(name);

  return {
    db,
    rows: (name: string) => tables[name],
    seed: (name: string, row: Row) => {
      tables[name].push({ ...DEFAULTS[name], ...row });
    },
    reset: () => Object.keys(tables).forEach((name) => (tables[name] = [])),
  };
}
