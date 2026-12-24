import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake };
});

const { db, fake } = (await import("../../config/database.js")) as any;
const { usageService } = await import("../../services/usage.service.js");

const MARCH = new Date("2026-03-01T00:00:00.000Z");
const FEBRUARY = new Date("2026-02-01T00:00:00.000Z");

const seedWorkspace = (tenantId: string, row: object) =>
  fake.seed("tenantUsage", { tenantId, periodStart: MARCH, ...row });
const seedUser = (userId: string, row: object) =>
  fake.seed("userUsage", { userId, periodStart: MARCH, ...row });

describe("usageService", () => {
  beforeEach(() => {
    fake.reset();
    vi.useFakeTimers({ now: new Date("2026-03-15T10:00:00.000Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("useQuestion", () => {
    it("counts for the workspace and for the person", async () => {
      expect(await usageService.useQuestion("t1", "ann")).toBeNull();
      expect(await usageService.useQuestion("t1", "bob")).toBeNull();
      expect(await usageService.useQuestion("t2", "ann")).toBeNull();

      expect(await usageService.getUsage("t1", "ann")).toMatchObject({
        queryCount: 2,
        userQueryCount: 2,
      });
      expect(await usageService.getUsage("t2", "bob")).toMatchObject({
        queryCount: 1,
        userQueryCount: 1,
      });
    });

    it("stops a person at the limit in every workspace, but nobody else", async () => {
      seedUser("ann", { queryCount: usageService.USER_QUERY_LIMIT });

      expect(await usageService.useQuestion("t1", "ann")).toBe("USER");
      expect(await usageService.useQuestion("t2", "ann")).toBe("USER");
      expect(await usageService.useQuestion("t1", "bob")).toBeNull();
      expect(await usageService.getUsage("t1", "ann")).toMatchObject({
        queryCount: 1,
      });
    });

    it("does not count for the person when the workspace is at its limit", async () => {
      seedWorkspace("t1", { queryCount: usageService.QUERY_LIMIT });

      expect(await usageService.useQuestion("t1", "ann")).toBe("WORKSPACE");
      expect(await usageService.getUsage("t1", "ann")).toMatchObject({
        userQueryCount: 0,
      });
    });

    it("starts at zero in a new month", async () => {
      const old = { periodStart: FEBRUARY, queryCount: 100 };
      seedWorkspace("t1", { ...old, processedCount: 50, documentCount: 7 });
      seedUser("ann", old);

      expect(await usageService.useQuestion("t1", "ann")).toBeNull();
      expect(await usageService.getUsage("t1", "ann")).toMatchObject({
        queryCount: 1,
        userQueryCount: 1,
        processedCount: 0,
        documentCount: 7,
      });
    });

    it("throws on a database error instead of reporting a limit", async () => {
      vi.spyOn(db, "$transaction").mockRejectedValue(new Error("DB down"));
      await expect(usageService.useQuestion("t1", "ann")).rejects.toThrow(
        "DB down",
      );
    });
  });

  describe("refundQuestion", () => {
    it("gives the question back to both", async () => {
      await usageService.useQuestion("t1", "ann");
      await usageService.refundQuestion("t1", "ann");
      expect(await usageService.getUsage("t1", "ann")).toMatchObject({
        queryCount: 0,
        userQueryCount: 0,
      });
    });

    it("never goes below zero and leaves an old month alone", async () => {
      seedWorkspace("t1", { queryCount: 0 });
      seedUser("ann", { queryCount: 5, periodStart: FEBRUARY });
      await usageService.refundQuestion("t1", "ann");
      expect(fake.rows("tenantUsage")[0].queryCount).toBe(0);
      expect(fake.rows("userUsage")[0].queryCount).toBe(5);
    });
  });

  describe("documents", () => {
    it("lets a workspace start documents up to the limit", async () => {
      seedWorkspace("t1", { processedCount: usageService.DOCUMENT_LIMIT - 1 });
      expect(await usageService.useDocument(db, "t1")).toBe(true);
      expect(await usageService.useDocument(db, "t1")).toBe(false);
      expect(await usageService.useDocument(db, "t2")).toBe(true);
    });

    it("counts uploads on their way, but not forgotten ones", async () => {
      seedWorkspace("t1", { processedCount: usageService.DOCUMENT_LIMIT - 1 });
      const upload = (minutesAgo: number) =>
        fake.seed("document", {
          id: `d${minutesAgo}`,
          organizationId: "t1",
          createdAt: new Date(Date.now() - minutesAgo * 60_000),
        });
      upload(11);
      expect(await usageService.hasRoomForDocument("t1")).toBe(true);
      upload(1);
      expect(await usageService.hasRoomForDocument("t1")).toBe(false);
      expect(await usageService.hasRoomForDocument("t2")).toBe(true);
    });

    it("has room again in a new month", async () => {
      seedWorkspace("t1", {
        processedCount: usageService.DOCUMENT_LIMIT,
        periodStart: FEBRUARY,
      });
      expect(await usageService.hasRoomForDocument("t1")).toBe(true);
      expect(await usageService.useDocument(db, "t1")).toBe(true);
    });
  });

  it("reports zeros and all limits when nothing was used", async () => {
    expect(await usageService.getUsage("t1", "ann")).toEqual({
      queryCount: 0,
      queryLimit: 100,
      userQueryCount: 0,
      userQueryLimit: 100,
      processedCount: 0,
      documentLimit: 50,
      documentCount: 0,
      periodStart: MARCH,
    });
  });
});
