import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { apiClient, wakeApi } from "@/lib/api/client";
import { isUnreachable } from "@/lib/api/errors";

const sync = () => apiClient.post("/api/auth/sync", {});

/**
 * Makes sure the API knows the signed-in user and the active organization.
 * Runs once per user and organization.
 */
export function useAuthSync() {
  const { isLoaded, isSignedIn, userId, orgId } = useAuth();

  const query = useQuery({
    queryKey: ["authSync", userId, orgId ?? null],
    queryFn: async () => {
      try {
        await sync();
      } catch (error) {
        if (!isUnreachable(error) || !(await wakeApi())) throw error;
        await sync();
      }
      return true;
    },
    enabled: isLoaded && isSignedIn,
    staleTime: Infinity,
    // wakeApi has already waited long enough for an API that is unreachable
    retry: (failures, error) => failures < 1 && !isUnreachable(error),
    retryDelay: 500,
  });

  return {
    /** The first sync only. A later refetch must not hide the page. */
    isSyncing: query.isLoading,
    /** Set only when there was never a successful sync to fall back on. */
    syncError: query.data ? null : query.error,
    retrySync: query.refetch,
  };
}
