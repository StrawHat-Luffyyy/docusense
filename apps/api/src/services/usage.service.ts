import { db } from "../config/database.js";
import type { Prisma } from "../generated/prisma/client.js";
import { logger } from "../utils/logger.js";

const QUERY_LIMIT = 100;
const USER_QUERY_LIMIT = 100;
const DOCUMENT_LIMIT = 50;

/** An upload link lives this long, so its document may still arrive */
const UPLOAD_LINK_MS = 10 * 60 * 1000;

/** Whose limit is reached */
type QuestionLimit = "USER" | "WORKSPACE";

class LimitReached extends Error {
  constructor(readonly limit: QuestionLimit) {
    super(`Monthly limit reached: ${limit}`);
  }
}

/** First moment of the current UTC month */
function currentPeriodStart(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Makes sure that the workspace has a row, and that it counts this month. */
async function openWorkspaceMonth(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<void> {
  const periodStart = currentPeriodStart();
  await tx.tenantUsage.createMany({
    data: [{ tenantId, periodStart }],
    skipDuplicates: true,
  });
  await tx.tenantUsage.updateMany({
    where: { tenantId, periodStart: { lt: periodStart } },
    data: { periodStart, queryCount: 0, processedCount: 0 },
  });
}

/** The same for one person. */
async function openUserMonth(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  const periodStart = currentPeriodStart();
  await tx.userUsage.createMany({
    data: [{ userId, periodStart }],
    skipDuplicates: true,
  });
  await tx.userUsage.updateMany({
    where: { userId, periodStart: { lt: periodStart } },
    data: { periodStart, queryCount: 0 },
  });
}

/**
 * Monthly limits, per UTC month. Each count goes up in one statement that also
 * checks the limit, so parallel requests cannot get past it.
 */
export const usageService = {
  /** Questions that all members of a workspace may ask together */
  QUERY_LIMIT,
  /** Questions one person may ask in all of their workspaces together */
  USER_QUERY_LIMIT,
  /** Documents a workspace may have processed. Trying again is free */
  DOCUMENT_LIMIT,

  /**
   * Uses up one question of the person and of the workspace, or of neither.
   * Returns the limit that is reached, if any, and throws when the usage could
   * not be checked.
   */
  async useQuestion(
    tenantId: string,
    userId: string,
  ): Promise<QuestionLimit | null> {
    try {
      await db.$transaction(async (tx) => {
        await openUserMonth(tx, userId);
        const user = await tx.userUsage.updateMany({
          where: { userId, queryCount: { lt: USER_QUERY_LIMIT } },
          data: { queryCount: { increment: 1 } },
        });
        if (user.count === 0) throw new LimitReached("USER");

        await openWorkspaceMonth(tx, tenantId);
        const workspace = await tx.tenantUsage.updateMany({
          where: { tenantId, queryCount: { lt: QUERY_LIMIT } },
          data: { queryCount: { increment: 1 } },
        });
        if (workspace.count === 0) throw new LimitReached("WORKSPACE");
      });
      return null;
    } catch (error) {
      if (!(error instanceof LimitReached)) throw error;
      logger.warn({ tenantId, limit: error.limit }, "Monthly question limit");
      return error.limit;
    }
  },

  /** Gives back a question that failed before any answer text was sent. */
  async refundQuestion(tenantId: string, userId: string): Promise<void> {
    const counted = {
      queryCount: { gt: 0 },
      periodStart: { gte: currentPeriodStart() },
    };
    const data = { queryCount: { decrement: 1 } };
    await db.$transaction([
      db.userUsage.updateMany({ where: { userId, ...counted }, data }),
      db.tenantUsage.updateMany({ where: { tenantId, ...counted }, data }),
    ]);
  },

  /**
   * Uses up one document. Returns false when the limit is reached. Runs in the
   * transaction that starts the document, so that both happen or neither.
   */
  async useDocument(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<boolean> {
    await openWorkspaceMonth(tx, tenantId);
    const { count } = await tx.tenantUsage.updateMany({
      where: { tenantId, processedCount: { lt: DOCUMENT_LIMIT } },
      data: { processedCount: { increment: 1 } },
    });
    if (count === 0) logger.warn({ tenantId }, "Monthly document limit");
    return count > 0;
  },

  /**
   * Whether another upload makes sense. Counts files that are on their way, so
   * that people hear it before they upload. useDocument() has the last word.
   */
  async hasRoomForDocument(tenantId: string): Promise<boolean> {
    const [usage, arriving] = await Promise.all([
      db.tenantUsage.findUnique({ where: { tenantId } }),
      db.document.count({
        where: {
          organizationId: tenantId,
          status: "PENDING",
          createdAt: { gt: new Date(Date.now() - UPLOAD_LINK_MS) },
        },
      }),
    ]);
    const processed =
      usage && usage.periodStart >= currentPeriodStart()
        ? usage.processedCount
        : 0;
    return processed + arriving < DOCUMENT_LIMIT;
  },

  /** Usage for the current month. Zeros when nothing was used yet. */
  async getUsage(tenantId: string, userId: string) {
    const periodStart = currentPeriodStart();
    const [workspace, user] = await Promise.all([
      db.tenantUsage.findUnique({ where: { tenantId } }),
      db.userUsage.findUnique({ where: { userId } }),
    ]);
    const isCurrent = (usage: { periodStart: Date } | null) =>
      !!usage && usage.periodStart >= periodStart;

    return {
      queryCount: isCurrent(workspace) ? workspace!.queryCount : 0,
      queryLimit: QUERY_LIMIT,
      userQueryCount: isCurrent(user) ? user!.queryCount : 0,
      userQueryLimit: USER_QUERY_LIMIT,
      processedCount: isCurrent(workspace) ? workspace!.processedCount : 0,
      documentLimit: DOCUMENT_LIMIT,
      /** Documents in the workspace now */
      documentCount: workspace?.documentCount ?? 0,
      periodStart,
    };
  },
};
