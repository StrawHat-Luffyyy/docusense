import { useAuth } from "@clerk/nextjs";

/**
 * What the signed-in user may do in the active organization. The API reads the
 * same role from the session token and has the final say.
 */
export function useCurrentMember() {
  const { orgRole } = useAuth();
  return {
    canManageDocuments: /^(org:)?(admin|owner|creator)$/i.test(orgRole ?? ""),
  };
}
