import { randomUUID } from "crypto";
import { clerkClient } from "@clerk/express";
import { db, withRetry } from "../config/database.js";
import {
  Role,
  User,
  Organization,
  OrganizationMember,
} from "../generated/prisma/client.js";
import { AppError } from "../middleware/errorHandler.js";
import { logger } from "../utils/logger.js";

const isUniqueViolation = (err: unknown) =>
  (err as { code?: string })?.code === "P2002";

/**
 * Maps Clerk organization role strings to internal Prisma Role enum. Only exact
 * names count, so a custom role like "org:billing_admin" gets no extra rights.
 */
export function mapClerkRoleToRole(clerkRole?: string | null): Role {
  switch (clerkRole?.toLowerCase().replace(/^org:/, "")) {
    case "owner":
    case "creator":
      return Role.OWNER;
    case "admin":
      return Role.ADMIN;
    default:
      return Role.MEMBER;
  }
}

export interface ClerkUserProfile {
  email?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  imageUrl?: string | null;
}

export interface SyncTenantContextParams {
  userId: string;
  orgId?: string | null;
  orgRole?: string | null;
  orgSlug?: string | null;
}

export interface SyncTenantContextResult {
  user: User;
  organization: Organization | null;
  membership: OrganizationMember | null;
}

/**
 * The address a user signs in with, if Clerk has verified it. Other addresses
 * may belong to somebody else.
 */
export function primaryVerifiedEmail(
  primaryId: string | null | undefined,
  addresses: { id: string; email: string; status?: string | null }[],
): string | undefined {
  return addresses.find((a) => a.id === primaryId && a.status === "verified")
    ?.email;
}

export async function fetchClerkProfile(
  userId: string,
): Promise<ClerkUserProfile> {
  const user = await clerkClient.users.getUser(userId);
  return {
    email: primaryVerifiedEmail(
      user.primaryEmailAddressId,
      user.emailAddresses.map((a) => ({
        id: a.id,
        email: a.emailAddress,
        status: a.verification?.status,
      })),
    ),
    firstName: user.firstName,
    lastName: user.lastName,
    imageUrl: user.imageUrl,
  };
}

async function updateUser(
  userId: string,
  { email, firstName, lastName, imageUrl }: ClerkUserProfile,
): Promise<User> {
  // Prisma leaves undefined fields unchanged
  const data = { firstName, lastName, imageUrl };
  if (email) {
    try {
      return await db.user.update({
        where: { id: userId },
        data: { ...data, email },
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      logger.warn({ userId }, "Email belongs to another user, keeping the old");
    }
  }
  return db.user.update({ where: { id: userId }, data });
}

/**
 * Synchronizes a user from Clerk into the local database (JIT provisioning).
 *
 * Only ever touches the row with this Clerk id. An email that another row
 * holds is not proof of being that user, so the new user gets a placeholder.
 */
export async function syncUser(
  userId: string,
  options?: {
    profile?: ClerkUserProfile;
    updateIfExists?: boolean;
  },
): Promise<User> {
  const existing = await db.user.findUnique({ where: { id: userId } });
  if (existing) {
    return options?.updateIfExists && options.profile
      ? updateUser(userId, options.profile)
      : existing;
  }

  let profile = options?.profile;
  if (!profile) {
    try {
      profile = await fetchClerkProfile(userId);
    } catch (err) {
      // A session can outlive its user by a minute: do not bring them back
      if ((err as { status?: number })?.status === 404) {
        throw new AppError(403, "This account no longer exists");
      }
      logger.warn(
        { err, userId },
        "Failed to fetch user from Clerk API, using fallback",
      );
    }
  }

  const placeholderEmail = `${userId}@user.clerk`;
  const create = (email: string) =>
    db.user.create({
      data: {
        id: userId,
        email,
        firstName: profile?.firstName ?? null,
        lastName: profile?.lastName ?? null,
        imageUrl: profile?.imageUrl ?? null,
      },
    });

  try {
    return await create(profile?.email || placeholderEmail);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Either a parallel request created this user, or the email is taken
    const created = await db.user.findUnique({ where: { id: userId } });
    return created ?? (await create(placeholderEmail));
  }
}

/**
 * Synchronizes an organization from Clerk into the local database (JIT provisioning).
 *
 * The Clerk id is the only identity of a tenant. Slugs can be reused, so a row
 * that holds the slug under another Clerk id is a different tenant.
 */
export async function syncOrganization(
  orgId: string,
  orgSlug?: string | null,
): Promise<Organization> {
  const resolvedOrg = await db.organization.findUnique({
    where: { clerkOrgId: orgId },
  });

  if (resolvedOrg) {
    return resolvedOrg;
  }

  let name = orgSlug || `Org ${orgId.slice(0, 8)}`;
  let slug = orgSlug || orgId;
  let imageUrl: string | null = null;

  try {
    const clerkOrg = await clerkClient.organizations.getOrganization({
      organizationId: orgId,
    });
    name = clerkOrg.name || name;
    slug = clerkOrg.slug || slug;
    imageUrl = clerkOrg.imageUrl || null;
  } catch (err) {
    // A session can outlive its organization by a minute: do not bring it back
    if ((err as { status?: number })?.status === 404) {
      throw new AppError(403, "This workspace no longer exists");
    }
    logger.warn(
      { err, orgId },
      "Failed to fetch org from Clerk API, using fallback",
    );
  }

  const create = (uniqueSlug: string) =>
    db.organization.create({
      data: { clerkOrgId: orgId, name, slug: uniqueSlug, imageUrl },
    });

  try {
    return await create(slug);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Either a parallel request created this organization, or the slug is taken
    const created = await db.organization.findUnique({
      where: { clerkOrgId: orgId },
    });
    return created ?? (await create(`${slug}-${randomUUID().slice(0, 8)}`));
  }
}

/** Applies a change made in Clerk. Does nothing if the row does not exist. */
export async function updateOrganization(
  clerkOrgId: string,
  data: { name: string; slug?: string | null; imageUrl?: string | null },
): Promise<void> {
  const { slug, ...rest } = data;
  const where = { clerkOrgId };
  try {
    await db.organization.updateMany({
      where,
      data: { ...rest, ...(slug && { slug }) },
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    logger.warn({ clerkOrgId }, "Slug is taken, keeping the old one");
    await db.organization.updateMany({ where, data: rest });
  }
}

/**
 * Synchronizes organization membership. Writes only when the role changed.
 */
export async function syncMembership(
  userId: string,
  organizationId: string,
  orgRole?: string | null,
): Promise<OrganizationMember> {
  const role = mapClerkRoleToRole(orgRole);
  const where = { userId_organizationId: { userId, organizationId } };

  const existing = await db.organizationMember.findUnique({ where });
  if (existing?.role === role) {
    return existing;
  }
  return db.organizationMember.upsert({
    where,
    update: { role },
    create: { userId, organizationId, role },
  });
}

/**
 * High-level helper to synchronize user, organization, and membership in one call.
 * Wrapped in withRetry for Render DB hibernation resilience.
 */
export async function syncTenantContext(
  params: SyncTenantContextParams,
): Promise<SyncTenantContextResult> {
  return await withRetry(async () => {
    // 1. Sync User
    const user = await syncUser(params.userId);

    // 2. Sync Org & Membership if orgId is provided
    let organization: Organization | null = null;
    let membership: OrganizationMember | null = null;

    if (params.orgId) {
      organization = await syncOrganization(params.orgId, params.orgSlug);
      membership = await syncMembership(
        user.id,
        organization.id,
        params.orgRole,
      );
    }

    return { user, organization, membership };
  }, "tenantSyncService.syncTenantContext");
}

export const tenantSyncService = {
  mapClerkRoleToRole,
  syncUser,
  syncOrganization,
  updateOrganization,
  syncMembership,
  syncTenantContext,
};
