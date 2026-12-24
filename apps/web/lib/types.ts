export type DocumentStatus =
  "PENDING" | "PROCESSING" | "INDEXED" | "FAILED" | "DELETED";

export interface DocumentItem {
  id: string;
  filename: string;
  status: DocumentStatus;
  /** Why processing failed, safe to show. Null unless the status is FAILED. */
  processingError?: string | null;
  isPublic: boolean;
  sharingToken: string | null;
  /** The link opens the file itself. Older links only show its details. */
  shareIncludesFile?: boolean;
  pageCount: number | null;
  chunkCount: number | null;
  sizeBytes: number | null;
  mimeType: string | null;
  indexedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityItem {
  id: string;
  filename: string;
  action: string;
  status: string;
  timestamp: string;
  sizeBytes: number;
}

/** The parts of GET /api/analytics that the app shows. */
export interface AnalyticsData {
  knowledgeBase: {
    totalChunks: number;
    storageUsedBytes: number;
    statusBreakdown: Partial<Record<DocumentStatus, number>>;
  };
  usage: {
    /** Questions of everybody in the workspace this month */
    queryCount: number;
    queryLimit: number;
    /** Questions of this person this month, in all workspaces */
    userQueryCount: number;
    userQueryLimit: number;
    /** Documents started this month */
    processedCount: number;
    documentLimit: number;
  };
  activityFeed: ActivityItem[];
}

export interface Citation {
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  chunkIndex: number;
  chunkId: string;
  contentPreview: string;
  score: number;
  /** Set in a saved chat when the document is gone. The preview is then empty. */
  isDeleted?: boolean;
}

/** A short-lived address of a stored file, from the /file endpoints. */
export interface FileAccess {
  url: string;
  filename: string;
  mimeType: string;
  expiresAt: string;
}

export interface RetrievalMetadata {
  retrievalTimeMs: number;
  generationTimeMs: number;
  chunksRetrieved: number;
  avgConfidence: number;
  citationCount: number;
  embeddingModel: string;
  llmModel: string;
}

/**
 * How an assistant message ended.
 * - interrupted: the connection closed before the server said it was done
 * - stopped: the user pressed Stop
 */
export type MessageStatus =
  "streaming" | "done" | "stopped" | "interrupted" | "error";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: MessageStatus;
  citations?: Citation[];
  metadata?: RetrievalMetadata;
  /** Set when status is "error". */
  error?: { message: string; canRetry: boolean };
}

export interface ConversationSummary {
  id: string;
  title: string;
  /** Documents the chat is limited to. Empty means the whole workspace. */
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SavedConversation extends ConversationSummary {
  messages: {
    id: string;
    role: "USER" | "ASSISTANT";
    content: string;
    citations: Citation[] | null;
    createdAt: string;
  }[];
}
