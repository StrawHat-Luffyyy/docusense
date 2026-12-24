import express, { Request, Response } from "express";
import { getAuth } from "@clerk/express";
import { z } from "zod";
import {
  requireAuth,
  injectTenantContext,
} from "../middleware/auth.middleware.js";
import { rateLimit } from "../middleware/rateLimit.middleware.js";
import {
  validateBody,
  validateUuidParam,
  withoutNul,
} from "../middleware/validate.js";
import {
  conversationService,
  MAX_TITLE_LENGTH,
  type ConversationOwner,
} from "../services/conversation.service.js";

export const conversationsRouter = express.Router();

/** Renaming and deleting chats, per tenant */
const writeLimiter = rateLimit({
  windowSec: 60,
  maxRequests: 60,
  prefix: "rl:conversation",
});

const renameSchema = z.object({
  title: z
    .string("Title is required")
    .overwrite(withoutNul)
    .trim()
    .min(1, "Title is required")
    .max(MAX_TITLE_LENGTH, "Title is too long"),
});

const validateConversationId = validateUuidParam(
  "id",
  "Invalid conversation ID",
);

const ownerOf = (req: Request): ConversationOwner => ({
  organizationId: req.tenantId!,
  userId: getAuth(req).userId!,
});

conversationsRouter.use(requireAuth, injectTenantContext);

conversationsRouter.get("/", async (req: Request, res: Response) => {
  res.json({ conversations: await conversationService.list(ownerOf(req)) });
});

conversationsRouter.get(
  "/:id",
  validateConversationId,
  async (req: Request, res: Response) => {
    const conversation = await conversationService.getWithMessages(
      ownerOf(req),
      req.params.id as string,
    );
    res.json({ conversation });
  },
);

conversationsRouter.patch(
  "/:id",
  writeLimiter,
  validateConversationId,
  validateBody(renameSchema),
  async (req: Request, res: Response) => {
    const { title } = req.body as z.infer<typeof renameSchema>;
    const conversation = await conversationService.rename(
      ownerOf(req),
      req.params.id as string,
      title,
    );
    res.json({ conversation });
  },
);

conversationsRouter.delete(
  "/:id",
  writeLimiter,
  validateConversationId,
  async (req: Request, res: Response) => {
    await conversationService.remove(ownerOf(req), req.params.id as string);
    res.json({ message: "Conversation deleted" });
  },
);
