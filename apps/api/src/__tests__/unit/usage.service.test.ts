import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// --- Mocks ---
const mockExecuteRaw = vi.fn();
const mockFindUnique = vi.fn();
const mockUpdateMany = vi.fn();

vi.mock("../../config/database.js", () => ({
  db: {
    $executeRaw: mockExecuteRaw,
    tenantUsage: { findUnique: mockFindUnique, updateMany: mockUpdateMany },
  },
}));

const { usageService } = await import("../../services/usage.service.js");

const TENANT_ID = "tenant-abc-123";
const PERIOD_START = new Date("2026-03-01T00:00:00.000Z");

describe("usageService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: new Date("2026-03-15T10:00:00.000Z") });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  describe("checkAndIncrementQuery", () => {
    it("allows the question when the statement changed a row", async () => {
      mockExecuteRaw.mockResolvedValue(1);

      expect(await usageService.checkAndIncrementQuery(TENANT_ID)).toBe(true);
    });

    it("refuses when the statement changed nothing", async () => {
      mockExecuteRaw.mockResolvedValue(0);

      expect(await usageService.checkAndIncrementQuery(TENANT_ID)).toBe(false);
    });

    it("uses a single statement with the UTC month and the limit", async () => {
      mockExecuteRaw.mockResolvedValue(1);

      await usageService.checkAndIncrementQuery(TENANT_ID);

      expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
      const values = mockExecuteRaw.mock.calls[0].slice(1);
      expect(values).toContain(TENANT_ID);
      expect(values).toContainEqual(PERIOD_START);
      expect(values).toContain(usageService.QUERY_LIMIT);
      expect(mockFindUnique).not.toHaveBeenCalled();
    });

    it("throws on a database error instead of reporting the limit", async () => {
      mockExecuteRaw.mockRejectedValue(new Error("DB connection failed"));

      await expect(
        usageService.checkAndIncrementQuery(TENANT_ID),
      ).rejects.toThrow("DB connection failed");
    });
  });

  describe("refundQuery", () => {
    it("only lowers a positive count of the current month", async () => {
      mockUpdateMany.mockResolvedValue({ count: 1 });

      await usageService.refundQuery(TENANT_ID);

      expect(mockUpdateMany).toHaveBeenCalledWith({
        where: {
          tenantId: TENANT_ID,
          queryCount: { gt: 0 },
          periodStart: { gte: PERIOD_START },
        },
        data: { queryCount: { decrement: 1 } },
      });
    });
  });

  describe("getTenantUsage", () => {
    it("returns the count of the current month", async () => {
      mockFindUnique.mockResolvedValue({
        queryCount: 42,
        documentCount: 7,
        periodStart: new Date("2026-03-04T12:00:00.000Z"),
      });

      expect(await usageService.getTenantUsage(TENANT_ID)).toEqual({
        queryCount: 42,
        documentCount: 7,
        queryLimit: usageService.QUERY_LIMIT,
        periodStart: PERIOD_START,
      });
    });

    it("returns zero questions when the stored count is from last month", async () => {
      mockFindUnique.mockResolvedValue({
        queryCount: 100,
        documentCount: 7,
        periodStart: new Date("2026-02-01T00:00:00.000Z"),
      });

      expect(await usageService.getTenantUsage(TENANT_ID)).toMatchObject({
        queryCount: 0,
        documentCount: 7,
        periodStart: PERIOD_START,
      });
    });

    it("returns zeros when no row exists", async () => {
      mockFindUnique.mockResolvedValue(null);

      expect(await usageService.getTenantUsage(TENANT_ID)).toEqual({
        queryCount: 0,
        documentCount: 0,
        queryLimit: usageService.QUERY_LIMIT,
        periodStart: PERIOD_START,
      });
    });
  });
});
