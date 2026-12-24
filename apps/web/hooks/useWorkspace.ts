import { useCallback, useEffect, useRef } from "react";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import { isInProgress } from "@/lib/documentStatus";
import type { AnalyticsData, DocumentItem } from "@/lib/types";

const POLL_INTERVAL_MS = 3000;
const RECOVERY_INTERVAL_MS = 10_000;

// Everything that belongs to a workspace is keyed by its organization
const documentsKey = (orgId: string) => ["documents", orgId];
const analyticsKey = (orgId: string) => ["analytics", orgId];

function useOrgId(): string {
  return useAuth().orgId ?? "";
}

/**
 * The workspace's documents. Polls while any of them is being processed, and
 * keeps trying after a refresh fails.
 */
export function useDocuments() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: documentsKey(orgId),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<{ documents: DocumentItem[] }>(
        "/api/documents",
        { signal },
      );
      return response.data.documents;
    },
    enabled: !!orgId,
    // Drop the data as soon as the user leaves the workspace
    gcTime: 0,
    refetchInterval: ({ state: { data, status } }) => {
      if (!data) return false;
      if (status === "error") return RECOVERY_INTERVAL_MS;
      return data.some(isInProgress) ? POLL_INTERVAL_MS : false;
    },
  });
}

export function useAnalytics() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const { data: documents } = useDocuments();

  const query = useQuery({
    queryKey: analyticsKey(orgId),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<AnalyticsData>("/api/analytics", {
        signal,
      });
      return response.data;
    },
    enabled: !!orgId,
    gcTime: 0,
  });

  // The totals change when a document is added, removed or changes status
  const fingerprint = documents?.map((d) => `${d.id}:${d.status}`).join();
  const lastFingerprint = useRef(fingerprint);
  useEffect(() => {
    const isFirstLoad = lastFingerprint.current === undefined;
    if (lastFingerprint.current === fingerprint) return;
    lastFingerprint.current = fingerprint;
    if (isFirstLoad) return;
    void queryClient.invalidateQueries({ queryKey: analyticsKey(orgId) });
  }, [fingerprint, orgId, queryClient]);

  return query;
}

/** Refetches documents and totals after something changed them. */
export function useRefreshWorkspace() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: documentsKey(orgId) }),
      queryClient.invalidateQueries({ queryKey: analyticsKey(orgId) }),
    ]);
  }, [orgId, queryClient]);
}

/** Starts processing again for documents that failed or got stuck. */
export function useRetryDocument() {
  const orgId = useOrgId();
  const refresh = useRefreshWorkspace();
  const mutationKey = ["retryDocument", orgId];

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (doc: DocumentItem) =>
      apiClient.post(`/api/documents/${doc.id}/process`, {}),
    onError: (error, doc) => {
      const message = getErrorMessage(error, "Couldn't retry. Try again.");
      toast.error(`${doc.filename}: ${message}`);
    },
    // The reason can have changed too. Busy until the new status is there.
    onSettled: refresh,
  });
  const retryingIds = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: ({ state }) => (state.variables as DocumentItem).id,
  });

  return { retryDocument: mutate, retryingIds };
}

/** Deletes documents. Several may run at once, and each reports its own failure. */
export function useDeleteDocument() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const refresh = useRefreshWorkspace();
  const mutationKey = ["deleteDocument", orgId];

  const { mutate } = useMutation({
    mutationKey,
    mutationFn: (doc: DocumentItem) =>
      apiClient.delete(`/api/documents/${doc.id}`),
    onSuccess: async (_, { id }) => {
      // A poll that started before the delete would bring the document back
      await queryClient.cancelQueries({ queryKey: documentsKey(orgId) });
      queryClient.setQueryData<DocumentItem[]>(documentsKey(orgId), (docs) =>
        docs?.filter((d) => d.id !== id),
      );
      void refresh();
    },
    onError: (error, doc) => {
      toast.error(
        getErrorMessage(error, `Couldn't delete ${doc.filename}. Try again.`),
      );
    },
  });
  const deletingIds = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: ({ state }) => (state.variables as DocumentItem).id,
  });

  return { deleteDocument: mutate, deletingIds };
}
