import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { apiClient } from "@/lib/api/client";
import type {
  AnalyticsData,
  DocumentItem,
  SavedConversation,
} from "@/lib/types";

type Reply = { status?: number; data?: unknown };
type Handler = (config: InternalAxiosRequestConfig) => Reply | Promise<Reply>;

/**
 * Answers apiClient requests from `routes`, keyed like "GET /api/documents".
 * Change a route during a test to change what the server says next. Requests
 * without a route fail the way an unreachable server does.
 */
export function fakeApi(routes: Record<string, Handler>) {
  apiClient.defaults.adapter = async (config) => {
    const handler = routes[`${config.method?.toUpperCase()} ${config.url}`];
    if (!handler) throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const { status = 200, data = {} } = await handler(config);
    const response = { config, data, status, headers: {}, statusText: "" };
    if (status < 400) return response;
    throw new AxiosError(`${status}`, "ERR", config, undefined, response);
  };
  return routes;
}

export function makeDocument(patch: Partial<DocumentItem> = {}): DocumentItem {
  const now = new Date().toISOString();
  return {
    id: "doc-1",
    filename: "report.pdf",
    status: "INDEXED",
    processingError: null,
    isPublic: false,
    sharingToken: null,
    pageCount: 3,
    chunkCount: 9,
    sizeBytes: 2048,
    mimeType: "application/pdf",
    indexedAt: now,
    createdAt: now,
    updatedAt: now,
    ...patch,
  };
}

/** A saved chat with one question and one answer. */
export function makeConversation(
  id: string,
  patch: Partial<SavedConversation> = {},
): SavedConversation {
  const now = new Date().toISOString();
  return {
    id,
    title: `Title of ${id}`,
    documentIds: [],
    createdAt: now,
    updatedAt: now,
    messages: [
      {
        id: `${id}-q`,
        role: "USER",
        content: `Question in ${id}`,
        citations: null,
        createdAt: now,
      },
      {
        id: `${id}-a`,
        role: "ASSISTANT",
        content: `Answer in ${id}`,
        citations: [],
        createdAt: now,
      },
    ],
    ...patch,
  };
}

export const emptyAnalytics: AnalyticsData = {
  knowledgeBase: { totalChunks: 0, storageUsedBytes: 0, statusBreakdown: {} },
  usage: {
    queryCount: 0,
    queryLimit: 100,
    userQueryCount: 0,
    userQueryLimit: 100,
    processedCount: 0,
    documentLimit: 50,
  },
  activityFeed: [],
};
