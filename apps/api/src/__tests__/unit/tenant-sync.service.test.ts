import { describe, it, expect, vi, beforeEach } from "vitest";
import { Role } from "../../generated/prisma/enums.js";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getOrganization: vi.fn(),
}));
vi.mock("@clerk/express", () => ({
  clerkClient: {
    users: { getUser: mocks.getUser },
    organizations: { getOrganization: mocks.getOrganization },
  },
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});

const { fake } = (await import("../../config/database.js")) as any;
const { tenantSyncService, mapClerkRoleToRole } =
  await import("../../services/tenant-sync.service.js");

const clerkUser = (over: Record<string, unknown> = {}) => ({
  primaryEmailAddressId: "e1",
  emailAddresses: [
    {
      id: "e1",
      emailAddress: "clerk@test.com",
      verification: { status: "verified" },
    },
  ],
  firstName: "Clerk",
  lastName: "User",
  imageUrl: "http://img.png",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.reset();
  mocks.getUser.mockResolvedValue(clerkUser());
  mocks.getOrganization.mockResolvedValue({
    name: "Acme Corp",
    slug: "acme",
    imageUrl: "http://org.png",
  });
});

describe("mapClerkRoleToRole", () => {
  it.each([
    ["org:owner", Role.OWNER],
    ["org:billing_admin", Role.MEMBER],
    ["org:non_owner", Role.MEMBER],
    ["creator", Role.OWNER],
    ["org:admin", Role.ADMIN],
    ["org:member", Role.MEMBER],
    ["guest", Role.MEMBER],
    [null, Role.MEMBER],
    [undefined, Role.MEMBER],
  ])("maps %s to %s", (clerkRole, role) => {
    expect(mapClerkRoleToRole(clerkRole)).toBe(role);
  });
});

describe("syncUser", () => {
  it("returns an existing user without calling Clerk", async () => {
    fake.seed("user", { id: "user_1", email: "a@test.com" });
    expect((await tenantSyncService.syncUser("user_1")).email).toBe(
      "a@test.com",
    );
    expect(mocks.getUser).not.toHaveBeenCalled();
  });

  it("creates a missing user from the Clerk profile", async () => {
    await tenantSyncService.syncUser("user_1");
    expect(fake.rows("user")).toEqual([
      {
        id: "user_1",
        email: "clerk@test.com",
        firstName: "Clerk",
        lastName: "User",
        imageUrl: "http://img.png",
      },
    ]);
  });

  it("never returns or changes another user that has the same email", async () => {
    const victim = { id: "victim", email: "clerk@test.com", firstName: "V" };
    fake.seed("user", victim);
    const user = await tenantSyncService.syncUser("attacker", {
      updateIfExists: true,
    });
    expect(user.id).toBe("attacker");
    expect(user.email).toBe("attacker@user.clerk");
    expect(fake.rows("user")[0]).toEqual(victim);
  });

  it("keeps the old email when the new one belongs to somebody else", async () => {
    fake.seed("user", { id: "victim", email: "victim@test.com" });
    fake.seed("user", { id: "user_1", email: "old@test.com" });
    const user = await tenantSyncService.syncUser("user_1", {
      profile: { email: "victim@test.com", firstName: "New" },
      updateIfExists: true,
    });
    expect(user).toMatchObject({
      id: "user_1",
      email: "old@test.com",
      firstName: "New",
    });
  });

  it("uses the primary address, and only when it is verified", async () => {
    const other = {
      id: "e0",
      emailAddress: "first@test.com",
      verification: { status: "verified" },
    };
    mocks.getUser.mockResolvedValue(
      clerkUser({ emailAddresses: [other, ...clerkUser().emailAddresses] }),
    );
    expect((await tenantSyncService.syncUser("user_1")).email).toBe(
      "clerk@test.com",
    );

    mocks.getUser.mockResolvedValue(
      clerkUser({
        emailAddresses: [
          other,
          {
            id: "e1",
            emailAddress: "boss@test.com",
            verification: { status: "unverified" },
          },
        ],
      }),
    );
    expect((await tenantSyncService.syncUser("user_2")).email).toBe(
      "user_2@user.clerk",
    );
  });

  it("survives two first requests at the same time", async () => {
    const users = await Promise.all([
      tenantSyncService.syncUser("user_1"),
      tenantSyncService.syncUser("user_1"),
    ]);
    expect(users.map((u) => u.id)).toEqual(["user_1", "user_1"]);
    expect(fake.rows("user")).toHaveLength(1);
  });
});

describe("syncOrganization", () => {
  it("creates a missing organization from Clerk", async () => {
    const org = await tenantSyncService.syncOrganization("org_1");
    expect(org).toMatchObject({
      clerkOrgId: "org_1",
      name: "Acme Corp",
      slug: "acme",
    });
  });

  it("never hands an existing tenant to a new Clerk org with the same slug", async () => {
    const victim = { id: "victim", clerkOrgId: "org_old", slug: "acme" };
    fake.seed("organization", victim);
    const org = await tenantSyncService.syncOrganization("org_new", "acme");
    expect(org.id).not.toBe("victim");
    expect(org.clerkOrgId).toBe("org_new");
    expect(org.slug).toMatch(/^acme-[0-9a-f]{8}$/);
    expect(fake.rows("organization")[0]).toEqual(victim);
  });

  it("survives two first requests at the same time", async () => {
    const orgs = await Promise.all([
      tenantSyncService.syncOrganization("org_1"),
      tenantSyncService.syncOrganization("org_1"),
    ]);
    expect(orgs[0].id).toBe(orgs[1].id);
    expect(fake.rows("organization")).toHaveLength(1);
  });

  it("does not bring back a user that Clerk deleted", async () => {
    mocks.getUser.mockRejectedValue(
      Object.assign(new Error("not found"), { status: 404 }),
    );
    await expect(tenantSyncService.syncUser("user_gone")).rejects.toMatchObject(
      { statusCode: 403 },
    );
    expect(fake.rows("user")).toHaveLength(0);
  });

  it("does not bring back an organization that Clerk deleted", async () => {
    mocks.getOrganization.mockRejectedValue(
      Object.assign(new Error("not found"), { status: 404 }),
    );
    await expect(
      tenantSyncService.syncOrganization("org_1", "acme"),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(fake.rows("organization")).toHaveLength(0);
  });

  it("still works from the session token while Clerk's API is down", async () => {
    mocks.getOrganization.mockRejectedValue(new Error("timeout"));
    expect(
      (await tenantSyncService.syncOrganization("org_1", "acme")).slug,
    ).toBe("acme");
  });
});

describe("syncMembership", () => {
  it("writes only when the role changed", async () => {
    const upsert = vi.spyOn(fake.db.organizationMember, "upsert");
    const sync = (role: string) =>
      tenantSyncService.syncMembership("user_1", "tenant", role);
    expect((await sync("org:admin")).role).toBe(Role.ADMIN);
    await sync("org:admin");
    expect(upsert).toHaveBeenCalledTimes(1);
    expect((await sync("org:member")).role).toBe(Role.MEMBER);
    expect(fake.rows("organizationMember")).toHaveLength(1);
    upsert.mockRestore();
  });
});
