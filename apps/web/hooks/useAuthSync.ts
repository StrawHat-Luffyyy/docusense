import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { apiClient } from "@/lib/api/client";
import { isUnreachable } from "@/lib/api/errors";

// The free host puts the API to sleep when idle, and waking it takes about a
// minute. Until then its proxy answers without CORS headers, which the browser
// reports as a network error. So keep asking for two minutes.
const WAKE_RETRY_MS = 5000;
const WAKE_RETRIES = 24;

/**
 * Makes sure the API knows the signed-in user and the active organization.
 * Runs once per user and organization.
 */
export function useAuthSync() {
  const { isLoaded, isSignedIn, userId, orgId } = useAuth();

  const query = useQuery({
    queryKey: ["authSync", userId, orgId ?? null],
    queryFn: async () => {
      await apiClient.post("/api/auth/sync", {});
      return true;
    },
    enabled: isLoaded && isSignedIn,
    staleTime: Infinity,
    retry: (failures, error) =>
      failures < (isUnreachable(error) ? WAKE_RETRIES : 1),
    retryDelay: (_, error) => (isUnreachable(error) ? WAKE_RETRY_MS : 500),
  });

  return {
    /** The first sync only. A later refetch must not hide the page. */
    isSyncing: query.isLoading,
    /** Set only when there was never a successful sync to fall back on. */
    syncError: query.data ? null : query.error,
    retrySync: query.refetch,
  };
}
