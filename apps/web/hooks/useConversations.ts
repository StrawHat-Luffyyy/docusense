import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { toast } from "sonner";
import { apiClient } from "@/lib/api/client";
import { getErrorMessage } from "@/lib/api/errors";
import type { ConversationSummary, SavedConversation } from "@/lib/types";

// Chats belong to a workspace, so everything is keyed by its organization
const listKey = (orgId: string) => ["conversations", orgId];

function useOrgId(): string {
  return useAuth().orgId ?? "";
}

/** The user's saved chats in this workspace, newest first. */
export function useConversations() {
  const orgId = useOrgId();
  return useQuery({
    queryKey: listKey(orgId),
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<{
        conversations: ConversationSummary[];
      }>("/api/conversations", { signal });
      return response.data.conversations;
    },
    enabled: !!orgId,
    // Drop the data as soon as the user leaves the workspace
    gcTime: 0,
  });
}

/** One saved chat with its messages. Loaded once each time it is opened. */
export function useConversation(id: string) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ["conversation", orgId, id],
    queryFn: async ({ signal }) => {
      const response = await apiClient.get<{ conversation: SavedConversation }>(
        `/api/conversations/${id}`,
        { signal },
      );
      return response.data.conversation;
    },
    enabled: !!orgId,
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useRefreshConversations() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: listKey(orgId) }),
    [orgId, queryClient],
  );
}

/** Changes the list at once after the server accepted a rename or delete. */
function useUpdateList() {
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const refresh = useRefreshConversations();
  return async (
    change: (chats: ConversationSummary[]) => ConversationSummary[],
  ) => {
    // A request that started before the change would bring the old state back
    await queryClient.cancelQueries({ queryKey: listKey(orgId) });
    queryClient.setQueryData<ConversationSummary[]>(
      listKey(orgId),
      (chats) => chats && change(chats),
    );
    void refresh();
  };
}

export function useRenameConversation() {
  const updateList = useUpdateList();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiClient.patch(`/api/conversations/${id}`, { title }),
    onSuccess: (_, { id, title }) =>
      updateList((chats) =>
        chats.map((chat) => (chat.id === id ? { ...chat, title } : chat)),
      ),
    onError: (error) => {
      toast.error(
        getErrorMessage(error, "Couldn't rename the chat. Try again."),
      );
    },
  }).mutate;
}

export function useDeleteConversation(onDeleted: (id: string) => void) {
  const updateList = useUpdateList();
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/conversations/${id}`),
    onSuccess: (_, id) => {
      onDeleted(id);
      return updateList((chats) => chats.filter((chat) => chat.id !== id));
    },
    onError: (error) => {
      toast.error(
        getErrorMessage(error, "Couldn't delete the chat. Try again."),
      );
    },
  }).mutate;
}
