import { db } from "../config/database.js";
import { pineconeService } from "./pinecone.service.js";
import { s3Service } from "./s3.service.js";
import { logger } from "../utils/logger.js";

const FILE_DELETE_CONCURRENCY = 20;

/**
 * Removes a tenant and everything stored for it. The database rows go last and
 * any earlier failure throws, so a repeated call picks up what is left.
 */
export async function deleteTenant(clerkOrgId: string): Promise<void> {
  const organization = await db.organization.findUnique({
    where: { clerkOrgId },
    select: { id: true },
  });
  if (!organization) return;
  const tenantId = organization.id;

  // Tells a running ingestion to stop and remove the vectors it wrote
  await db.document.updateMany({
    where: { organizationId: tenantId },
    data: { status: "DELETED", sharingToken: null, isPublic: false },
  });

  await pineconeService.deleteTenantVectors(tenantId);

  const documents = await db.document.findMany({
    where: { organizationId: tenantId },
    select: { storageKey: true },
  });
  for (let i = 0; i < documents.length; i += FILE_DELETE_CONCURRENCY) {
    await Promise.all(
      documents
        .slice(i, i + FILE_DELETE_CONCURRENCY)
        .map((document) => s3Service.deleteObject(document.storageKey)),
    );
  }

  // Cascades to documents, chunks, members and conversations
  await db.$transaction([
    db.organization.deleteMany({ where: { id: tenantId } }),
    db.tenantUsage.deleteMany({ where: { tenantId } }),
  ]);
  logger.info({ tenantId, files: documents.length }, "Tenant deleted");
}
