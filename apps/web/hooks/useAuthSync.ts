import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/nextjs";
import { apiClient } from "@/lib/api/client";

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
  });

  return {
    /** The first sync only. A later refetch must not hide the page. */
    isSyncing: query.isLoading,
    /** Set only when there was never a successful sync to fall back on. */
    syncError: query.data ? null : query.error,
    retrySync: query.refetch,
  };
}
