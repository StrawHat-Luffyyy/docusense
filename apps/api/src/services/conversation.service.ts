import { db } from "../config/database.js";
import type { Prisma } from "../generated/prisma/client.js";
import { AppError } from "../middleware/errorHandler.js";
import { withoutNul } from "../middleware/validate.js";
import type { Citation } from "../types/citation.js";

/** A chat belongs to one user within one organization. Every query uses both. */
export interface ConversationOwner {
  organizationId: string;
  userId: string;
}

export const MAX_TITLE_LENGTH = 100;
const LIST_LIMIT = 50;

const summaryFields = {
  id: true,
  title: true,
  documentIds: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ConversationSelect;

/** The same answer for a missing chat and for somebody else's */
const notFound = () => new AppError(404, "Conversation not found", "NOT_FOUND");

function titleFrom(question: string): string {
  const title = question.replace(/\s+/g, " ").trim();
  return title.length > MAX_TITLE_LENGTH
    ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…`
    : title;
}

/** `isDeleted` is set when the document is gone from the workspace. */
type SavedCitation = Citation & { isDeleted?: true };

/** Blanks the quoted text of documents that are gone from the workspace. */
async function hideDeletedSources<T extends { citations: unknown }>(
  organizationId: string,
  messages: T[],
) {
  const saved = messages.map((message) => ({
    ...message,
    citations: message.citations as SavedCitation[] | null,
  }));
  const documentIds = saved.flatMap(
    ({ citations }) => citations?.map((c) => c.documentId) ?? [],
  );
  if (documentIds.length === 0) return saved;

  const documents = await db.document.findMany({
    where: {
      id: { in: [...new Set(documentIds)] },
      organizationId,
      status: { not: "DELETED" },
    },
    select: { id: true },
  });
  const existing = new Set(documents.map((document) => document.id));
  return saved.map((message) => ({
    ...message,
    citations:
      message.citations?.map((citation): SavedCitation =>
        existing.has(citation.documentId)
          ? citation
          : { ...citation, contentPreview: "", isDeleted: true },
      ) ?? null,
  }));
}

export const conversationService = {
  async list(owner: ConversationOwner) {
    return db.conversation.findMany({
      where: { ...owner },
      orderBy: { updatedAt: "desc" },
      take: LIST_LIMIT,
      select: summaryFields,
    });
  },

  /** Throws a 404 unless the chat is this user's, in this organization. */
  async find(owner: ConversationOwner, id: string) {
    const conversation = await db.conversation.findFirst({
      where: { id, ...owner },
      select: summaryFields,
    });
    if (!conversation) throw notFound();
    return conversation;
  },

  async getWithMessages(owner: ConversationOwner, id: string) {
    const conversation = await this.find(owner, id);
    const messages = await db.message.findMany({
      where: { conversation: { id, ...owner } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        role: true,
        content: true,
        citations: true,
        createdAt: true,
      },
    });
    return {
      ...conversation,
      messages: await hideDeletedSources(owner.organizationId, messages),
    };
  },

  /** The last messages of a chat, oldest first. */
  async recentMessages(owner: ConversationOwner, id: string, count: number) {
    const messages = await db.message.findMany({
      where: { conversation: { id, ...owner } },
      orderBy: { createdAt: "desc" },
      take: count,
      select: { role: true, content: true },
    });
    return messages.reverse();
  },

  async rename(owner: ConversationOwner, id: string, title: string) {
    const { count } = await db.conversation.updateMany({
      where: { id, ...owner },
      data: { title },
    });
    if (count === 0) throw notFound();
    return this.find(owner, id);
  },

  async remove(owner: ConversationOwner, id: string): Promise<void> {
    const { count } = await db.conversation.deleteMany({
      where: { id, ...owner },
    });
    if (count === 0) throw notFound();
  },

  /**
   * Saves a question with its answer, and creates the chat with its first one.
   * Throws a 404 if an existing chat was deleted in the meantime.
   */
  async saveExchange(
    owner: ConversationOwner,
    exchange: {
      conversationId: string;
      isNew: boolean;
      documentIds: string[];
      question: string;
      answer: string;
      citations: Citation[];
    },
  ): Promise<void> {
    const { conversationId, documentIds, question, answer } = exchange;
    let answeredAt = new Date();

    await db.$transaction(async (tx) => {
      if (exchange.isNew) {
        await tx.conversation.create({
          data: {
            id: conversationId,
            title: titleFrom(question),
            documentIds,
            ...owner,
          },
        });
      } else {
        const { count } = await tx.conversation.updateMany({
          where: { id: conversationId, ...owner },
          data: { documentIds, updatedAt: answeredAt },
        });
        if (count === 0) throw notFound();
        // Messages are ordered by time. The update above makes other answers
        // to this chat wait, so every pair gets later times than the last one,
        // even if two tabs ask at once.
        const last = await tx.message.findFirst({
          where: { conversationId },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        });
        const earliest = (last?.createdAt.getTime() ?? 0) + 2;
        answeredAt = new Date(Math.max(answeredAt.getTime(), earliest));
      }
      await tx.message.createMany({
        data: [
          {
            conversationId,
            role: "USER",
            content: question,
            createdAt: new Date(answeredAt.getTime() - 1),
          },
          {
            conversationId,
            role: "ASSISTANT",
            content: withoutNul(answer),
            citations: exchange.citations as unknown as Prisma.InputJsonValue,
            createdAt: answeredAt,
          },
        ],
      });
    });
  },
};
