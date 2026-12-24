/** The people and workspaces of the fake Clerk. */
export const ORGANIZATIONS = {
  org_acme: { name: "Acme Research", slug: "acme-research" },
  org_globex: { name: "Globex Legal", slug: "globex-legal" },
};
export type OrgId = keyof typeof ORGANIZATIONS;

export const USERS: Record<
  string,
  { name: string; email: string; roles: Partial<Record<OrgId, string>> }
> = {
  user_ada: {
    name: "Ada Admin",
    email: "ada@example.com",
    roles: { org_acme: "org:admin", org_globex: "org:admin" },
  },
  user_max: {
    name: "Max Member",
    email: "max@example.com",
    roles: { org_acme: "org:member", org_globex: "org:member" },
  },
  user_new: { name: "Nia New", email: "nia@example.com", roles: {} },
};

export interface FakeSession {
  userId: string;
  orgId: OrgId | null;
}

/** Holds a FakeSession as JSON. The page and the middleware both read it. */
export const SESSION_COOKIE = "fake_clerk_session";

export function parseSession(value: string | undefined): FakeSession | null {
  if (!value) return null;
  try {
    return JSON.parse(decodeURIComponent(value)) as FakeSession;
  } catch {
    return null;
  }
}
