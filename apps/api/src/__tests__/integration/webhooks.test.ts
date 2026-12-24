import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { Webhook } from "svix";

const mocks = vi.hoisted(() => ({
  deleteTenantVectors: vi.fn(),
  deleteObject: vi.fn(),
  secret: `whsec_${Buffer.from("test-signing-key").toString("base64")}`,
}));
vi.mock("../../config/env.js", async (original) => {
  process.env.CLERK_WEBHOOK_SECRET = mocks.secret;
  return original<object>();
});
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: () => ({}),
  clerkClient: {},
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: vi.fn(),
}));
vi.mock("../../services/s3.service.js", () => ({
  s3Service: { deleteObject: mocks.deleteObject },
}));
vi.mock("../../services/pinecone.service.js", () => ({
  pineconeService: { deleteTenantVectors: mocks.deleteTenantVectors },
}));

const { createApp } = await import("../../app.js");
const { fake } = (await import("../../config/database.js")) as any;
const app = createApp();

function send(type: string, data: object, secret = mocks.secret) {
  const body = JSON.stringify({ type, data });
  const now = new Date();
  return request(app)
    .post("/api/webhooks/clerk")
    .set("Content-Type", "application/json")
    .set("svix-id", "msg_1")
    .set("svix-timestamp", String(Math.floor(now.getTime() / 1000)))
    .set("svix-signature", new Webhook(secret).sign("msg_1", now, body))
    .send(body);
}

const userEvent = (email: string, status = "verified") => ({
  id: "user_1",
  primary_email_address_id: "e1",
  email_addresses: [
    { id: "e0", email_address: "other@test.com", verification: { status } },
    { id: "e1", email_address: email, verification: { status } },
  ],
  first_name: "New",
  last_name: null,
  image_url: null,
});
const membershipEvent = (role: string) => ({
  role,
  organization: { id: "org_1" },
  public_user_data: { user_id: "user_1" },
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.reset();
  fake.seed("user", { id: "user_1", email: "old@test.com" });
  fake.seed("organization", {
    id: "tenant-1",
    clerkOrgId: "org_1",
    slug: "one",
    name: "One",
  });
});

describe("Clerk webhook signature", () => {
  it("rejects a wrong key, a changed body and missing headers", async () => {
    const wrongKey = `whsec_${Buffer.from("other").toString("base64")}`;
    const forged = await send("user.deleted", { id: "user_1" }, wrongKey);
    expect(forged.status).toBe(400);
    expect(forged.body.code).toBe("INVALID_SIGNATURE");

    const bare = await request(app)
      .post("/api/webhooks/clerk")
      .send({ type: "user.deleted", data: { id: "user_1" } });
    expect(bare.status).toBe(400);

    const noBody = await request(app).post("/api/webhooks/clerk");
    expect(noBody.status).toBe(400);
    expect(fake.rows("user")).toHaveLength(1);
  });

  // Prisma reads `{ id: undefined }` as "every row"
  it.each([
    ["user.updated", {}],
    ["user.deleted", {}],
    ["user.deleted", { id: null }],
    ["user.deleted", { id: { not: "" } }],
    ["organization.updated", { name: "Taken over" }],
    ["organization.deleted", {}],
    ["organizationMembership.deleted", {}],
    [
      "organizationMembership.deleted",
      { public_user_data: {}, organization: {} },
    ],
    [
      "organizationMembership.deleted",
      { public_user_data: { user_id: "user_1" }, organization: {} },
    ],
  ])("changes nothing for %s without an id: %j", async (type, data) => {
    fake.seed("organizationMember", {
      id: "m1",
      userId: "user_1",
      organizationId: "tenant-1",
      role: "ADMIN",
    });
    const tables = ["user", "organization", "organizationMember"];
    const before = structuredClone(tables.map(fake.rows));

    expect((await send(type, data)).status).toBe(500);
    expect(tables.map(fake.rows)).toEqual(before);
  });
});

describe("Clerk webhook events", () => {
  it("updates a user with the primary email", async () => {
    expect((await send("user.updated", userEvent("new@test.com"))).status).toBe(
      200,
    );
    expect(fake.rows("user")[0]).toMatchObject({
      email: "new@test.com",
      firstName: "New",
    });
  });

  it("does not fail for an email that is taken or not verified", async () => {
    fake.seed("user", { id: "user_2", email: "taken@test.com" });
    expect(
      (await send("user.updated", userEvent("taken@test.com"))).status,
    ).toBe(200);
    expect(
      (await send("user.updated", userEvent("x@test.com", "unverified")))
        .status,
    ).toBe(200);
    expect(fake.rows("user").map((u: any) => u.email)).toEqual([
      "old@test.com",
      "taken@test.com",
    ]);
  });

  it("removes a deleted user, and a late event does not bring it back", async () => {
    fake.seed("organizationMember", {
      id: "m1",
      userId: "user_1",
      organizationId: "tenant-1",
      role: "MEMBER",
    });
    for (const type of ["user.deleted", "user.deleted", "user.created"]) {
      expect((await send(type, userEvent("new@test.com"))).status).toBe(200);
    }
    expect(fake.rows("user")).toHaveLength(0);
    expect(fake.rows("organizationMember")).toHaveLength(0);
  });

  it("updates an organization, and a taken slug does not block the rest", async () => {
    fake.seed("organization", { id: "t2", clerkOrgId: "org_2", slug: "two" });
    const res = await send("organization.updated", {
      id: "org_1",
      name: "Renamed",
      slug: "two",
      image_url: null,
    });
    expect(res.status).toBe(200);
    expect(fake.rows("organization")).toMatchObject([
      { id: "tenant-1", name: "Renamed", slug: "one" },
      { id: "t2", clerkOrgId: "org_2", slug: "two" },
    ]);
  });

  it("follows memberships, in any order and more than once", async () => {
    const role = () => fake.rows("organizationMember")[0]?.role;
    await send("organizationMembership.created", membershipEvent("org:admin"));
    await send("organizationMembership.created", membershipEvent("org:admin"));
    expect(fake.rows("organizationMember")).toHaveLength(1);
    expect(role()).toBe("ADMIN");
    await send("organizationMembership.updated", membershipEvent("org:member"));
    expect(role()).toBe("MEMBER");
    await send("organizationMembership.deleted", membershipEvent("org:member"));
    const again = await send(
      "organizationMembership.deleted",
      membershipEvent("org:member"),
    );
    expect(again.status).toBe(200);
    expect(role()).toBeUndefined();

    fake.reset(); // user and organization not known yet
    const early = await send(
      "organizationMembership.created",
      membershipEvent("org:admin"),
    );
    expect(early.status).toBe(200);
    expect(fake.rows("organizationMember")).toHaveLength(0);
  });

  it("removes everything of a deleted organization, and only that", async () => {
    fake.seed("organization", { id: "t2", clerkOrgId: "org_2", slug: "two" });
    fake.seed("tenantUsage", { tenantId: "tenant-1" });
    fake.seed("tenantUsage", { tenantId: "t2" });
    for (const [id, organizationId] of [
      ["d1", "tenant-1"],
      ["d2", "tenant-1"],
      ["d3", "t2"],
    ]) {
      fake.seed("document", { id, organizationId, storageKey: `key-${id}` });
    }

    // A failure half way keeps the rows, so the retry can finish the job
    mocks.deleteObject.mockRejectedValueOnce(new Error("s3 down"));
    expect((await send("organization.deleted", { id: "org_1" })).status).toBe(
      500,
    );
    expect(fake.rows("document")).toHaveLength(3);
    expect(fake.rows("document")[0].status).toBe("DELETED");

    mocks.deleteObject.mockClear();
    expect((await send("organization.deleted", { id: "org_1" })).status).toBe(
      200,
    );
    expect(mocks.deleteTenantVectors).toHaveBeenLastCalledWith("tenant-1");
    expect(mocks.deleteObject.mock.calls).toEqual([["key-d1"], ["key-d2"]]);
    expect(fake.rows("organization").map((o: any) => o.id)).toEqual(["t2"]);
    expect(fake.rows("document").map((d: any) => d.id)).toEqual(["d3"]);
    expect(fake.rows("tenantUsage").map((u: any) => u.tenantId)).toEqual([
      "t2",
    ]);

    expect((await send("organization.deleted", { id: "org_1" })).status).toBe(
      200,
    );
  });
});
