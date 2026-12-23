import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { randomUUID } from "crypto";

/** Real HTTP requests through the whole app, with an in-memory database. */
const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: mocks.auth,
  clerkClient: {},
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});
// Not ready: the limiter uses its in-memory window
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: vi.fn(),
}));

const { createApp } = await import("../../app.js");
const { fake } = (await import("../../config/database.js")) as any;
const { resetMemoryFallbackStore } =
  await import("../../middleware/rateLimit.middleware.js");
const app = createApp();

const CHAT = randomUUID();
const NOT_FOUND = { error: "Conversation not found", code: "NOT_FOUND" };

const signIn = (user = "alice", org = "a") =>
  mocks.auth.mockReturnValue({ userId: user, orgId: `org_${org}` });

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute));

const seedChat = (over: Record<string, unknown> = {}) =>
  fake.seed("conversation", {
    id: CHAT,
    title: "Limits",
    organizationId: "tenant-a",
    userId: "alice",
    documentIds: [],
    createdAt: at(0),
    updatedAt: at(0),
    ...over,
  });

const citation = (documentId: string) => ({
  documentId,
  documentName: `${documentId}.pdf`,
  pageNumber: 1,
  chunkIndex: 0,
  chunkId: `${documentId}_0`,
  contentPreview: `secret of ${documentId}`,
  score: 0.9,
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.reset();
  resetMemoryFallbackStore();
  for (const org of ["a", "b"]) {
    fake.seed("organization", {
      id: `tenant-${org}`,
      clerkOrgId: `org_${org}`,
      slug: org,
      name: org,
    });
  }
  for (const id of ["alice", "bob"]) {
    fake.seed("user", { id, email: `${id}@example.com` });
  }
  signIn();
});

type Route = ["get" | "patch" | "delete", string, object?];
const ONE_CHAT: Route[] = [
  ["get", `/api/conversations/${CHAT}`],
  ["patch", `/api/conversations/${CHAT}`, { title: "Taken over" }],
  ["delete", `/api/conversations/${CHAT}`],
];
const call = ([method, path, body]: Route) =>
  request(app)
    [method](path)
    .send(body as any);

describe("access to conversations", () => {
  const ROUTES: Route[] = [["get", "/api/conversations"], ...ONE_CHAT];

  it.each(ROUTES)("%s %s needs a session and an organization", async (...r) => {
    seedChat();
    mocks.auth.mockReturnValue({});
    expect((await call(r)).status).toBe(401);
    mocks.auth.mockReturnValue({ userId: "alice" });
    expect((await call(r)).status).toBe(403);
    expect(fake.rows("conversation")).toHaveLength(1);
  });

  describe.each([
    ["another user in the same organization", "bob", "a"],
    ["the same user in another organization", "alice", "b"],
    ["another user in another organization", "bob", "b"],
  ])("%s", (_name, user, org) => {
    it.each(ONE_CHAT)("gets the 404 of an unknown id: %s", async (...r) => {
      signIn(user, org);
      const unknown = await call(r);
      expect(unknown.status).toBe(404);
      expect(unknown.body).toEqual(NOT_FOUND);

      seedChat();
      const before = { ...fake.rows("conversation")[0] };
      const foreign = await call(r);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual(NOT_FOUND);
      expect(fake.rows("conversation")).toEqual([before]);
    });

    it("does not see the chat in the list", async () => {
      seedChat();
      signIn(user, org);
      const res = await call(["get", "/api/conversations"]);
      expect(res.body).toEqual({ conversations: [] });
    });
  });
});

describe("GET /api/conversations", () => {
  it("lists the newest 50 first, without owner fields", async () => {
    for (let i = 0; i < 55; i++) {
      seedChat({ id: randomUUID(), title: `Chat ${i}`, updatedAt: at(i) });
    }
    const { conversations } = (await call(["get", "/api/conversations"])).body;

    expect(conversations).toHaveLength(50);
    expect(conversations[0].title).toBe("Chat 54");
    expect(conversations[49].title).toBe("Chat 5");
    expect(Object.keys(conversations[0]).sort()).toEqual([
      "createdAt",
      "documentIds",
      "id",
      "title",
      "updatedAt",
    ]);
  });
});

describe("GET /api/conversations/:id", () => {
  it("returns the messages in order", async () => {
    seedChat();
    fake.seed("message", {
      id: "m2",
      conversationId: CHAT,
      role: "ASSISTANT",
      content: "50 MB",
      citations: [],
      createdAt: at(2),
    });
    fake.seed("message", {
      id: "m1",
      conversationId: CHAT,
      role: "USER",
      content: "What is the limit?",
      createdAt: at(1),
    });

    const res = await call(ONE_CHAT[0]);

    expect(res.status).toBe(200);
    expect(res.body.conversation).toMatchObject({ id: CHAT, title: "Limits" });
    expect(res.body.conversation.messages).toEqual([
      {
        id: "m1",
        role: "USER",
        content: "What is the limit?",
        citations: null,
        createdAt: at(1).toISOString(),
      },
      {
        id: "m2",
        role: "ASSISTANT",
        content: "50 MB",
        citations: [],
        createdAt: at(2).toISOString(),
      },
    ]);
  });

  it("blanks citations of documents that are not in the workspace", async () => {
    const documents = [
      ["kept", "tenant-a", "INDEXED"],
      ["deleting", "tenant-a", "DELETED"],
      ["foreign", "tenant-b", "INDEXED"],
    ];
    for (const [id, organizationId, status] of documents) {
      fake.seed("document", { id, organizationId, status });
    }
    seedChat();
    fake.seed("message", {
      id: "m1",
      conversationId: CHAT,
      role: "ASSISTANT",
      content: "Answer [1][2][3][4]",
      citations: ["kept", "deleting", "foreign", "gone"].map(citation),
      createdAt: at(1),
    });

    const res = await call(ONE_CHAT[0]);

    const [{ citations }] = res.body.conversation.messages;
    expect(citations[0]).toEqual(citation("kept"));
    for (const [i, id] of ["deleting", "foreign", "gone"].entries()) {
      expect(citations[i + 1]).toEqual({
        ...citation(id),
        contentPreview: "",
        isDeleted: true,
      });
    }
  });
});

describe("PATCH and DELETE /api/conversations/:id", () => {
  it("renames a chat with a trimmed title", async () => {
    seedChat();
    const res = await call([
      "patch",
      `/api/conversations/${CHAT}`,
      { title: "  Upload\0 limits " },
    ]);
    expect(res.status).toBe(200);
    expect(res.body.conversation.title).toBe("Upload limits");
    expect(fake.rows("conversation")[0].title).toBe("Upload limits");
  });

  it.each([[{}], [{ title: "  " }], [{ title: "a".repeat(101) }]])(
    "rejects a bad title",
    async (body) => {
      seedChat();
      const res = await call(["patch", `/api/conversations/${CHAT}`, body]);
      expect(res.status).toBe(400);
      expect(fake.rows("conversation")[0].title).toBe("Limits");
    },
  );

  it("deletes a chat with its messages and nothing else", async () => {
    const other = randomUUID();
    seedChat();
    seedChat({ id: other });
    fake.seed("message", { id: "m1", conversationId: CHAT });
    fake.seed("message", { id: "m2", conversationId: other });

    expect((await call(ONE_CHAT[2])).status).toBe(200);

    expect(fake.rows("conversation").map((c: any) => c.id)).toEqual([other]);
    expect(fake.rows("message").map((m: any) => m.id)).toEqual(["m2"]);
  });

  it("rejects an id that is not a UUID", async () => {
    const res = await call(["delete", "/api/conversations/1"]);
    expect(res.status).toBe(400);
  });

  it("limits the rate of writes, not of reads", async () => {
    const statuses = [];
    for (let i = 0; i < 61; i++)
      statuses.push((await call(ONE_CHAT[2])).status);
    expect(statuses.slice(0, 60)).toEqual(new Array(60).fill(404));
    expect(statuses[60]).toBe(429);
    expect((await call(["get", "/api/conversations"])).status).toBe(200);
  });
});
