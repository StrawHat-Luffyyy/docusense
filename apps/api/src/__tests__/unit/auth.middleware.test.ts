import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  syncTenantContext: vi.fn(),
}));
vi.mock("@clerk/express", () => ({ getAuth: mocks.auth, clerkClient: {} }));
vi.mock("../../services/tenant-sync.service.js", async (original) => ({
  ...(await original<object>()),
  tenantSyncService: { syncTenantContext: mocks.syncTenantContext },
}));
vi.mock("../../config/database.js", () => ({ db: {}, withRetry: vi.fn() }));

const { requireAuth, injectTenantContext, requireRole } =
  await import("../../middleware/auth.middleware.js");
const { resetMemoryFallbackStore } =
  await import("../../middleware/rateLimit.middleware.js");
const { errorHandler } = await import("../../middleware/errorHandler.js");

const app = express();
app.get("/", requireAuth, injectTenantContext, (req, res) => {
  res.json({ tenantId: req.tenantId, role: req.tenantRole });
});
app.get(
  "/admin",
  injectTenantContext,
  requireRole(["ADMIN", "OWNER"]),
  (_req, res) => {
    res.json({ ok: true });
  },
);
app.use(errorHandler);

describe("auth middleware", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetMemoryFallbackStore();
    mocks.auth.mockReturnValue({
      userId: "user_1",
      orgId: "org_1",
      orgRole: "org:member",
    });
    // The stored role is out of date on purpose
    mocks.syncTenantContext.mockResolvedValue({
      organization: { id: "tenant-1" },
      membership: { role: "OWNER" },
    });
  });

  it("needs a session and an organization", async () => {
    mocks.auth.mockReturnValue({});
    expect((await request(app).get("/")).status).toBe(401);
    mocks.auth.mockReturnValue({ userId: "user_1" });
    expect((await request(app).get("/")).status).toBe(403);
    expect(mocks.syncTenantContext).not.toHaveBeenCalled();
  });

  it("takes the role from the session token", async () => {
    expect((await request(app).get("/")).body).toEqual({
      tenantId: "tenant-1",
      role: "MEMBER",
    });
    expect((await request(app).get("/admin")).status).toBe(403);
  });

  it("limits a user across all workspaces, and nobody else", async () => {
    for (let i = 0; i < 300; i++) {
      mocks.auth.mockReturnValue({ userId: "user_1", orgId: `org_${i}` });
      expect((await request(app).get("/")).status).toBe(200);
    }
    const refused = await request(app).get("/");
    expect(refused.status).toBe(429);
    expect(refused.body.code).toBe("RATE_LIMITED");

    mocks.auth.mockReturnValue({ userId: "user_2", orgId: "org_1" });
    expect((await request(app).get("/")).status).toBe(200);
  });

  it("does not tell the client why the database failed", async () => {
    mocks.syncTenantContext.mockRejectedValue(
      Object.assign(new Error("Can't reach database server at db:5432"), {
        code: "P1001",
      }),
    );
    const res = await request(app).get("/");
    expect(res.status).toBe(500);
    expect(res.text).not.toContain("5432");
  });
});
