import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { randomUUID } from "crypto";

/**
 * Tries every route of the API as somebody who has no right to the data. A
 * route that is missing from ROUTES below fails the first test.
 *
 * Runs on the in-memory database, or on a real one that may be emptied:
 *   TEST_DATABASE_URL=postgresql://... npx vitest run isolation
 */
const mocks = vi.hoisted(() => {
  if (process.env.TEST_DATABASE_URL) {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  }
  return { auth: vi.fn(), enqueue: vi.fn(), vectorIds: [] as string[] };
});
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: mocks.auth,
  clerkClient: {
    users: { getUser: vi.fn().mockRejectedValue(new Error("offline")) },
  },
}));
vi.mock("../../config/database.js", async (importOriginal) => {
  if (process.env.TEST_DATABASE_URL) return importOriginal();
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const { db } = createFakeDb();
  // The monthly limit is one raw statement: always allow
  db.$executeRaw = async () => 1;
  return { db, withRetry: (fn: () => unknown) => fn() };
});
// Not ready: the limiter uses its in-memory window
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: mocks.enqueue,
}));
vi.mock("../../services/s3.service.js", () => ({
  s3Service: {
    createPresignedPutUrl: async (key: string) => `https://storage/${key}`,
    createPresignedGetUrl: async (key: string) => `https://storage/${key}`,
    getObjectSize: async () => 1000,
    copyObject: async () => {},
    deleteObject: async () => {},
  },
}));
// The worst vector database: it ignores namespaces and filters
vi.mock("@pinecone-database/pinecone", () => {
  const namespace = () => ({
    query: async () => ({
      matches: mocks.vectorIds.map((id) => ({ id, score: 0.9 })),
    }),
    deleteMany: async () => {},
  });
  return {
    Pinecone: class {
      Index = () => ({ namespace });
    },
    Errors: {},
  };
});
// The worst model: it repeats everything it was given
vi.mock("../../config/ai.js", () => {
  const repeat = ({ contents, config }: any) => ({
    text: JSON.stringify([contents, config.systemInstruction]),
  });
  return {
    aiConfig: { embeddingDimensions: 1 },
    genAI: {
      models: {
        embedContent: async ({ contents }: any) => ({
          embeddings: contents.map(() => ({ values: [1] })),
        }),
        generateContent: async (params: any) => repeat(params),
        generateContentStream: async function* (params: any) {
          yield repeat(params);
        },
      },
    },
  };
});

// Records what is mounted where, because Express 5 does not tell afterwards
const mounted: [string, any][] = [];
const { use } = express.application;
vi.spyOn(express.application, "use").mockImplementation(function (
  this: unknown,
  ...args: any[]
) {
  if (typeof args[0] === "string") mounted.push([args[0], args[1]]);
  return (use as any).apply(this, args);
} as any);

const { createApp } = await import("../../app.js");
const { db } = await import("../../config/database.js");
const { resetMemoryFallbackStore } =
  await import("../../middleware/rateLimit.middleware.js");
const app = createApp();

/** In every value of Alice's workspace that nobody else may see */
const SECRET = "alicesecret";
const DOC = randomUUID();
const SHARED_DOC = randomUUID();
const DETAILS_DOC = randomUUID();
const CHAT = randomUUID();
const OWN_DOC = randomUUID();
const token = (name: string) => `${SECRET}-${name}`;

interface Ids {
  document: string;
  chat: string;
}
const ALICES: Ids = { document: DOC, chat: CHAT };
const unknownIds = (): Ids => ({ document: randomUUID(), chat: randomUUID() });

interface RouteCase {
  /** Who may call it at all */
  access: "public" | "signed-in" | "member" | "admin";
  /** The route has something of one workspace, or of one user, in it */
  request?: (ids: Ids) => { path?: string; body?: object };
  /** Routes that name one resource answer 404 for somebody else's */
  names?: "document" | "chat";
  /** What a rightful call answers. */
  ok?: number;
}

const ROUTES: Record<string, RouteCase> = {
  "GET /api/health": { access: "public" },
  "POST /api/webhooks/clerk": { access: "public", ok: 400 }, // no signature
  "GET /api/public/documents/:token": {
    access: "public",
    request: () => ({ path: `/api/public/documents/${token("shared")}` }),
  },
  "GET /api/public/documents/:token/file": {
    access: "public",
    request: () => ({ path: `/api/public/documents/${token("shared")}/file` }),
  },
  "POST /api/auth/sync": { access: "signed-in" },
  "GET /api/documents/": { access: "member" },
  "POST /api/documents/upload/init": {
    access: "member",
    request: () => ({
      body: { filename: "a.pdf", contentType: "application/pdf", sizeBytes: 9 },
    }),
  },
  "POST /api/documents/:id/process": {
    access: "member",
    names: "document",
    request: ({ document }) => ({ path: `/api/documents/${document}/process` }),
    ok: 409, // already indexed
  },
  "PATCH /api/documents/:id/share": {
    access: "admin",
    names: "document",
    request: ({ document }) => ({
      path: `/api/documents/${document}/share`,
      body: { isPublic: true },
    }),
  },
  "DELETE /api/documents/:id": {
    access: "admin",
    names: "document",
    request: ({ document }) => ({ path: `/api/documents/${document}` }),
  },
  "GET /api/documents/:id/file": {
    access: "member",
    names: "document",
    request: ({ document }) => ({ path: `/api/documents/${document}/file` }),
  },
  "POST /api/chat/": {
    access: "member",
    names: "chat",
    request: ({ chat }) => ({
      body: { message: "What is in it?", conversationId: chat },
    }),
  },
  "GET /api/conversations/": { access: "member" },
  "GET /api/conversations/:id": {
    access: "member",
    names: "chat",
    request: ({ chat }) => ({ path: `/api/conversations/${chat}` }),
  },
  "PATCH /api/conversations/:id": {
    access: "member",
    names: "chat",
    request: ({ chat }) => ({
      path: `/api/conversations/${chat}`,
      body: { title: "Taken over" },
    }),
  },
  "DELETE /api/conversations/:id": {
    access: "member",
    names: "chat",
    request: ({ chat }) => ({ path: `/api/conversations/${chat}` }),
  },
  "GET /api/usage/": { access: "member" },
  "GET /api/analytics/": { access: "member" },
};
const cases = Object.entries(ROUTES);
const isPrivate = ([, { access }]: (typeof cases)[number]) =>
  access !== "public";

function call(route: string, ids: Ids = ALICES) {
  const [method, pattern] = route.split(" ");
  const { path = pattern, body } = ROUTES[route].request?.(ids) ?? {};
  const pending = (request(app) as any)[method.toLowerCase()](path);
  return (body ? pending.send(body) : pending) as request.Test;
}

/** Everything a caller can see, without what differs between any two calls. */
const visible = (res: request.Response) => {
  const {
    date,
    "x-correlation-id": _id,
    "x-ratelimit-remaining": _remaining,
    ...headers
  } = res.headers;
  return { status: res.status, text: res.text, headers };
};

const signIn = (user: string, org: string | null, role = "org:admin") =>
  mocks.auth.mockReturnValue(
    org
      ? { userId: user, orgId: `org_${org}`, orgRole: role, orgSlug: org }
      : { userId: user },
  );
const signInAsAlice = () => signIn("alice", "a");

const TABLES = [
  "user",
  "organization",
  "organizationMember",
  "document",
  "documentChunk",
  "conversation",
  "message",
] as const;
const everything = async () =>
  Object.fromEntries(
    await Promise.all(
      TABLES.map(async (name) => [name, await (db as any)[name].findMany()]),
    ),
  );

beforeEach(async () => {
  resetMemoryFallbackStore();
  mocks.enqueue.mockReset();
  await db.organization.deleteMany({});
  await db.user.deleteMany({});
  await db.tenantUsage.deleteMany({});

  // Alice and Carol share a workspace, Bob has his own
  for (const [org, name] of [
    ["a", SECRET],
    ["b", "Bobs"],
  ]) {
    await db.organization.create({
      data: { id: `tenant-${org}`, clerkOrgId: `org_${org}`, slug: org, name },
    });
  }
  for (const id of ["alice", "bob", "carol"]) {
    const email = `${id === "alice" ? SECRET : id}@example.com`;
    await db.user.create({ data: { id, email } });
    for (const org of ["a", "b"]) {
      await db.organizationMember.create({
        data: {
          userId: id,
          organizationId: `tenant-${org}`,
          role: "ADMIN",
        },
      });
    }
  }
  const document = (id: string, over: object = {}) =>
    db.document.create({
      data: {
        id,
        organizationId: "tenant-a",
        filename: `${SECRET}.pdf`,
        mimeType: "application/pdf",
        sizeBytes: 1000,
        storageKey: `tenant-a/documents/${id}/${SECRET}.pdf`,
        status: "INDEXED",
        ...over,
      },
    });
  await document(DOC);
  await document(SHARED_DOC, {
    isPublic: true,
    sharingToken: token("shared"),
    sharedAt: new Date(),
    shareIncludesFile: true,
  });
  await document(DETAILS_DOC, {
    isPublic: true,
    sharingToken: token("details"),
    sharedAt: new Date(),
  });
  await document(OWN_DOC, {
    organizationId: "tenant-b",
    filename: "bobs.pdf",
    storageKey: "tenant-b/bobs.pdf",
  });
  mocks.vectorIds = [];
  for (const documentId of [DOC, OWN_DOC]) {
    const id = `${documentId}_0`;
    mocks.vectorIds.push(id);
    await db.documentChunk.create({
      data: {
        id,
        documentId,
        chunkIndex: 0,
        content: documentId === DOC ? `${SECRET} text` : "bobs text",
      },
    });
  }
  await db.conversation.create({
    data: {
      id: CHAT,
      title: SECRET,
      organizationId: "tenant-a",
      userId: "alice",
    },
  });
  await db.message.createMany({
    data: [
      { conversationId: CHAT, role: "USER", content: `${SECRET} question` },
      { conversationId: CHAT, role: "ASSISTANT", content: `${SECRET} answer` },
    ],
  });
  signInAsAlice();
});
afterAll(() => vi.restoreAllMocks());

it("covers every route of the app", () => {
  const found: string[] = [];
  const collect = (stack: any[], prefix: string) => {
    for (const { route, handle } of stack) {
      if (route) {
        for (const method of Object.keys(route.methods)) {
          found.push(`${method.toUpperCase()} ${prefix}${route.path}`);
        }
      } else if (handle.stack && prefix) {
        throw new Error("A router inside a router: teach this test its path");
      }
    }
  };
  collect((app as any).router.stack, "");
  for (const [prefix, router] of mounted) collect(router.stack, prefix);

  expect(found.sort()).toEqual(Object.keys(ROUTES).sort());
});

describe("the rightful user", () => {
  // Otherwise the refusals below could come from a broken request
  it.each(cases)("%s works", async (route, { ok = 200 }) => {
    // The fake Redis is always down
    if (route === "GET /api/health") return;
    expect((await call(route)).status).toBe(ok);
  });
});

describe("no session or no workspace", () => {
  it.each(cases.filter(isPrivate))("%s", async (route, { access }) => {
    const before = await everything();

    mocks.auth.mockReturnValue({ userId: null });
    const signedOut = await call(route);
    expect(signedOut.status).toBe(401);

    signIn("bob", null);
    const noWorkspace = await call(route);
    expect(noWorkspace.status).toBe(access === "signed-in" ? 200 : 403);

    for (const res of [signedOut, noWorkspace]) {
      expect(res.text).not.toContain(SECRET);
    }
    expect(await everything()).toEqual(before);
  });
});

describe.each([
  ["another user in another workspace", "bob", "b"],
  ["the same user in another workspace", "alice", "b"],
  ["another user in the same workspace", "carol", "a"],
])("%s", (_name, user, org) => {
  const isForeign = ({ names }: RouteCase) =>
    names === "chat" || (names === "document" && org !== "a");

  it.each(cases.filter(([, route]) => isForeign(route)))(
    "%s answers exactly as for an unknown id, and changes nothing",
    async (route) => {
      signIn(user, org);
      const before = await everything();
      const foreign = await call(route);
      const unknown = await call(route, unknownIds());

      expect(foreign.status).toBe(404);
      expect(visible(foreign)).toEqual(visible(unknown));
      expect(foreign.text).not.toContain(SECRET);
      expect(await everything()).toEqual(before);
      expect(mocks.enqueue).not.toHaveBeenCalled();
    },
  );

  it.each(cases.filter((c) => isPrivate(c) && !isForeign(c[1])))(
    "%s shows nothing private",
    async (route) => {
      if (org === "a") return; // the documents are Carol's too
      signIn(user, org);
      const { text } = await call(route);
      // Alice may see her own address
      expect(text.replace(user === "alice" ? /"email":"[^"]*"/ : "", ""))
        .not //
        .toContain(SECRET);
    },
  );
});

describe("ids inside a question", () => {
  const ask = (body: object) =>
    request(app)
      .post("/api/chat")
      .send({ message: "What is in it?", ...body });

  it("reads only the asker's workspace, whatever the vector search returns", async () => {
    signIn("bob", "b");
    const res = await ask({});
    expect(res.text).toContain("bobs text");
    expect(res.text).not.toContain(SECRET);
    expect(res.text).not.toContain(DOC);
  });

  it("treats a foreign document like an unknown one", async () => {
    signIn("bob", "b");
    const foreign = await ask({ documentIds: [DOC] });
    const unknown = await ask({ documentIds: [randomUUID()] });
    expect(foreign.status).toBe(409);
    expect(visible(foreign)).toEqual(visible(unknown));

    const mixed = await ask({ documentIds: [OWN_DOC, DOC] });
    expect(mixed.text).toContain("bobs text");
    expect(mixed.text).not.toContain(SECRET);
    // Nothing tells which of the ids was not used
    expect(mixed.text).not.toContain(DOC);
  });
});

describe("roles", () => {
  const adminOnly = cases.filter(([, { access }]) => access === "admin");

  it.each(adminOnly)("%s is refused before the id is looked at", async (r) => {
    const before = await everything();
    for (const role of [
      "org:member",
      "org:billing_admin",
      "org:admin_assistant",
      "org:not_owner",
      "administrator",
      "org:org:admin",
      "org:admin ",
      "",
      undefined,
    ]) {
      mocks.auth.mockReturnValue({
        userId: "carol",
        orgId: "org_a",
        orgRole: role,
      });
      const known = await call(r);
      expect(known.status).toBe(403);
      expect(visible(known)).toEqual(visible(await call(r, unknownIds())));
    }
    const { organizationMember: _roles, ...rest } = await everything();
    const { organizationMember: _before, ...restBefore } = before;
    expect(rest).toEqual(restBefore);
  });
});

describe("public links", () => {
  const open = (name: string) =>
    request(app).get(`/api/public/documents/${name}`);

  it("needs no session and reveals no ids, keys or tokens", async () => {
    mocks.auth.mockReturnValue({ userId: null });
    const res = await open(token("shared"));
    const {
      filename,
      mimeType,
      sizeBytes,
      status,
      pageCount,
      chunkCount,
      includesFile,
      workspaceName,
      ...rest
    } = res.body.document;
    expect([filename, mimeType, sizeBytes, status, workspaceName]).toEqual([
      `${SECRET}.pdf`,
      "application/pdf",
      1000,
      "INDEXED",
      SECRET,
    ]);
    expect([pageCount, chunkCount, includesFile]).toEqual([null, null, true]);
    for (const [name, value] of Object.entries(rest)) {
      expect(name).toMatch(/^(shared|created|updated|indexed)At$/);
      expect(value === null || typeof value === "string").toBe(true);
    }
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("keeps an old link at details only", async () => {
    const details = await open(token("details"));
    expect(details.body.document.includesFile).toBe(false);
    const file = await open(`${token("details")}/file`);
    expect(file.status).toBe(404);
    expect(visible(file)).toEqual(visible(await open("unknown/file")));
  });

  it.each([
    ["revoked", { isPublic: false }],
    ["deleted", { status: "DELETED" as const }],
  ])("a %s document answers like an unknown token", async (_name, data) => {
    await db.document.update({ where: { id: SHARED_DOC }, data });
    for (const path of ["", "/file"]) {
      const res = await open(token("shared") + path);
      expect(res.status).toBe(404);
      expect(visible(res)).toEqual(visible(await open(`unknown${path}`)));
    }
  });

  it.each([
    ["with a zero byte", "%00"],
    ["with dots", "%2e%2e"],
    ["with an escape that is cut off", "%F0%9F"],
    ["that is far too long", "a".repeat(5000)],
    ["null", "null"],
  ])("a token %s finds nothing and is no server error", async (_name, name) => {
    for (const path of ["", "/file"]) {
      const { status } = await open(name + path);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
    }
  });
});
