-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "countedAt" TIMESTAMP(3);

-- Documents from before the limit are never counted, also when they are retried
UPDATE "Document" SET "countedAt" = "createdAt" WHERE "status" <> 'PENDING';

-- AlterTable
ALTER TABLE "TenantUsage" ADD COLUMN     "processedCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "UserUsage" (
    "userId" TEXT NOT NULL,
    "queryCount" INTEGER NOT NULL DEFAULT 0,
    "periodStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserUsage_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "UserUsage" ADD CONSTRAINT "UserUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
