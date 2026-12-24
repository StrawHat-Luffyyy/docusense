import express, { Request, Response } from "express";
import { Webhook } from "svix";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";
import { db, withRetry } from "../config/database.js";
import {
  tenantSyncService,
  primaryVerifiedEmail,
} from "../services/tenant-sync.service.js";
import { deleteTenant } from "../services/tenant-cleanup.service.js";

export const webhookRouter = express.Router();

/** Prisma ignores undefined in a filter, so a missing id would match every row. */
function requireId(id: unknown): string {
  if (typeof id !== "string" || !id) throw new Error("Event without an id");
  return id;
}

/**
 * Applies a Clerk event. Events can arrive twice or out of order, so users and
 * organizations are never created here: a late "created" would bring back a
 * deleted one. Tenant sync creates them on the first signed-in request.
 */
async function handleClerkEvent(type: string, data: any): Promise<void> {
  switch (type) {
    case "user.created":
    case "user.updated": {
      const user = await db.user.findUnique({
        where: { id: requireId(data.id) },
      });
      if (!user) return;
      await tenantSyncService.syncUser(user.id, {
        profile: {
          email: primaryVerifiedEmail(
            data.primary_email_address_id,
            (data.email_addresses ?? []).map((address: any) => ({
              id: address.id,
              email: address.email_address,
              status: address.verification?.status,
            })),
          ),
          firstName: data.first_name,
          lastName: data.last_name,
          imageUrl: data.image_url,
        },
        updateIfExists: true,
      });
      return;
    }
    case "user.deleted":
      // Cascades to memberships and conversations
      await db.user.deleteMany({ where: { id: requireId(data.id) } });
      return;

    case "organization.created":
    case "organization.updated":
      await tenantSyncService.updateOrganization(requireId(data.id), {
        name: data.name,
        slug: data.slug,
        imageUrl: data.image_url,
      });
      return;
    case "organization.deleted":
      await deleteTenant(requireId(data.id));
      return;

    case "organizationMembership.created":
    case "organizationMembership.updated": {
      const [user, organization] = await Promise.all([
        db.user.findUnique({ where: { id: data.public_user_data.user_id } }),
        db.organization.findUnique({
          where: { clerkOrgId: data.organization.id },
        }),
      ]);
      if (!user || !organization) return;
      await tenantSyncService.syncMembership(
        user.id,
        organization.id,
        data.role,
      );
      return;
    }
    case "organizationMembership.deleted":
      await db.organizationMember.deleteMany({
        where: {
          userId: requireId(data.public_user_data.user_id),
          organization: { clerkOrgId: requireId(data.organization.id) },
        },
      });
      return;
  }
}

webhookRouter.post(
  "/clerk",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req: Request, res: Response) => {
    let evt: any;
    try {
      if (!Buffer.isBuffer(req.body)) throw new Error("Body is not JSON");
      evt = new Webhook(env.CLERK_WEBHOOK_SECRET).verify(
        req.body.toString("utf-8"),
        {
          "svix-id": String(req.headers["svix-id"] ?? ""),
          "svix-timestamp": String(req.headers["svix-timestamp"] ?? ""),
          "svix-signature": String(req.headers["svix-signature"] ?? ""),
        },
      );
    } catch (err) {
      logger.warn({ err }, "Webhook signature verification failed");
      return res
        .status(400)
        .json({ error: "Invalid signature", code: "INVALID_SIGNATURE" });
    }

    const eventType: string = evt.type;
    logger.info({ eventType }, "Received Clerk Webhook");
    try {
      await withRetry(
        () => handleClerkEvent(eventType, evt.data),
        `webhook:${eventType}`,
      );
      return res.status(200).json({ success: true });
    } catch (error) {
      logger.error(
        { err: error, eventType },
        "Error processing webhook, returning 500 so Clerk retries",
      );
      return res.status(500).json({
        error: "Something went wrong. The event will be retried.",
        code: "INTERNAL_ERROR",
      });
    }
  },
);
