import { Request, Response, NextFunction } from "express";
import { getAuth } from "@clerk/express";
import { AppError } from "./errorHandler.js";
import { rateLimiters } from "./rateLimit.middleware.js";
import { Role } from "../generated/prisma/enums.js";
import {
  tenantSyncService,
  mapClerkRoleToRole,
} from "../services/tenant-sync.service.js";

export { mapClerkRoleToRole };

/** Refuses requests without a session, and users who send far too many. */
export const requireAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const auth = getAuth(req);
  if (!auth.userId) {
    return next(new AppError(401, "Unauthorized: Please sign in"));
  }
  return rateLimiters.user(req, res, next);
};

export const injectTenantContext = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const auth = getAuth(req);
    const { userId, orgId, orgRole, orgSlug } = auth;

    if (!userId) {
      return next(new AppError(401, "Unauthorized: Please sign in"));
    }

    if (!orgId) {
      return next(
        new AppError(403, "Forbidden: No active organization selected"),
      );
    }

    const { organization } = await tenantSyncService.syncTenantContext({
      userId,
      orgId,
      orgRole,
      orgSlug,
    });

    req.tenantId = organization!.id;
    // From the session token, never the stored row, which can be out of date
    req.tenantRole = mapClerkRoleToRole(orgRole);
    next();
  } catch (error) {
    next(error);
  }
};

export const requireRole = (allowedRoles: Role[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.tenantRole || !allowedRoles.includes(req.tenantRole)) {
      return next(new AppError(403, "Forbidden: Insufficient permissions"));
    }
    next();
  };
};
