import { randomUUID } from "crypto";
import { db } from "../config/database.js";
import { logger } from "../utils/logger.js";

const QUERY_LIMIT = 100;

/** First moment of the current UTC month */
function currentPeriodStart(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export const usageService = {
  /** Questions a workspace may ask per UTC month */
  QUERY_LIMIT,

  /**
   * Uses up one question. Returns false only when the monthly limit is
   * reached, and throws when the usage could not be checked.
   *
   * One statement does the monthly reset, the check and the increment, so
   * parallel requests cannot get past the limit.
   */
  async checkAndIncrementQuery(tenantId: string): Promise<boolean> {
    const periodStart = currentPeriodStart();
    const now = new Date();

    const updatedRows = await db.$executeRaw`
      INSERT INTO "TenantUsage" AS u
        ("id", "tenantId", "queryCount", "documentCount", "periodStart", "createdAt", "updatedAt")
      VALUES (${randomUUID()}, ${tenantId}, 1, 0, ${periodStart}, ${now}, ${now})
      ON CONFLICT ("tenantId") DO UPDATE SET
        "queryCount" = CASE
          WHEN u."periodStart" < EXCLUDED."periodStart" THEN 1
          ELSE u."queryCount" + 1
        END,
        "periodStart" = GREATEST(u."periodStart", EXCLUDED."periodStart"),
        "updatedAt" = EXCLUDED."updatedAt"
      WHERE u."periodStart" < EXCLUDED."periodStart"
        OR u."queryCount" < ${QUERY_LIMIT}`;

    if (updatedRows === 0) {
      logger.warn({ tenantId }, "Tenant has reached the monthly query limit");
      return false;
    }
    return true;
  },

  /** Gives back a question that failed before any answer text was sent. */
  async refundQuery(tenantId: string): Promise<void> {
    await db.tenantUsage.updateMany({
      where: {
        tenantId,
        queryCount: { gt: 0 },
        periodStart: { gte: currentPeriodStart() },
      },
      data: { queryCount: { decrement: 1 } },
    });
  },

  /** Usage for the current UTC month. Zeros when nothing was used yet. */
  async getTenantUsage(tenantId: string) {
    const periodStart = currentPeriodStart();
    const usage = await db.tenantUsage.findUnique({ where: { tenantId } });

    return {
      queryCount:
        usage && usage.periodStart >= periodStart ? usage.queryCount : 0,
      documentCount: usage?.documentCount ?? 0,
      queryLimit: QUERY_LIMIT,
      periodStart,
    };
  },
};
