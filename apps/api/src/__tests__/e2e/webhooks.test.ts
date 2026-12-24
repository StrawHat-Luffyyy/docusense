import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { FILE_TYPES } from "../../services/extract.types.js";
import { settingsFromEnv, startStack, until, type Stack } from "./stack.js";

const settings = settingsFromEnv();
const TEXT = Buffer.from("Every employee gets 27 vacation days per year.");

describe.skipIf(!settings)("Clerk webhooks", () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack(settings!);
    // The files share one database, so each waits for the ones before it
  }, 600_000);
  afterAll(() => stack?.stop());

  const count = async (table: string, where: string, value: string) =>
    (
      await stack.sql.query(
        `SELECT count(*)::int AS n FROM "${table}" WHERE "${where}" = $1`,
        [value],
      )
    ).rows[0].n as number;
  const newWorkspace = async () => {
    const orgId = `org_${randomUUID()}`;
    const userId = `user_${randomUUID()}`;
    const who = { userId, orgId, orgRole: "org:admin", orgName: "Acme" };
    const admin = stack.as(who);
    const documentId = await admin.index("a.txt", FILE_TYPES.txt, TEXT);
    const { conversationId } = await admin.ask("Vacation days?");
    const { rows } = await stack.sql.query(
      `SELECT id FROM "Organization" WHERE "clerkOrgId" = $1`,
      [orgId],
    );
    return {
      orgId,
      userId,
      admin,
      documentId,
      conversationId: conversationId!,
      tenant: rows[0].id as string,
    };
  };
  const filesOf = async (tenant: string) =>
    (await stack.s3.list()).filter((key) => key.includes(tenant));

  it("refuses a wrong signature", async () => {
    const { orgId, tenant } = await newWorkspace();
    const forged = await stack.sendWebhook(
      "organization.deleted",
      { id: orgId },
      { secret: `whsec_${Buffer.from("something else").toString("base64")}` },
    );
    expect(forged.status).toBe(400);
    expect(await count("Organization", "id", tenant)).toBe(1);
  }, 30_000);

  it("removes everything of a deleted organization, and only that", async () => {
    const gone = await newWorkspace();
    const kept = await newWorkspace();
    await gone.admin.upload("never-processed.txt", FILE_TYPES.txt, TEXT);
    expect(await filesOf(gone.tenant)).toHaveLength(2);

    stack.fakes.forget(gone.orgId);
    const send = () =>
      stack.sendWebhook("organization.deleted", { id: gone.orgId });
    expect((await send()).status).toBe(200);

    expect(await count("Organization", "id", gone.tenant)).toBe(0);
    expect(await count("Document", "organizationId", gone.tenant)).toBe(0);
    expect(await count("DocumentChunk", "documentId", gone.documentId)).toBe(0);
    expect(await count("Conversation", "organizationId", gone.tenant)).toBe(0);
    expect(await count("Message", "conversationId", gone.conversationId)).toBe(
      0,
    );
    expect(await count("TenantUsage", "tenantId", gone.tenant)).toBe(0);
    expect(stack.fakes.vectors(gone.tenant)).toEqual([]);
    expect(await filesOf(gone.tenant)).toEqual([]);

    expect(await kept.admin.document(kept.documentId)).toBeDefined();
    expect(stack.fakes.vectors(kept.tenant)).toHaveLength(1);
    expect(await filesOf(kept.tenant)).toHaveLength(1);

    // Again, and late events, and a session that is still open
    expect((await send()).status).toBe(200);
    for (const type of ["organization.created", "organization.updated"]) {
      const late = await stack.sendWebhook(type, {
        id: gone.orgId,
        name: "Acme",
        slug: "acme",
      });
      expect(late.status).toBe(200);
    }
    const open = await gone.admin.call("GET", "/api/documents");
    expect(open.status).toBe(403);
    expect(await count("Organization", "clerkOrgId", gone.orgId)).toBe(0);
  }, 60_000);

  it("stops a running job of a deleted organization", async () => {
    const { orgId, tenant, admin } = await newWorkspace();
    stack.fakes.setFault("embed", { delayMs: 1500, times: 1 });
    const id = await admin.upload("b.txt", FILE_TYPES.txt, TEXT);
    const calls = stack.fakes.calls.length;
    await admin.process(id);
    await until(() =>
      stack.fakes.calls.slice(calls).some((c) => c.operation === "embed"),
    );
    const res = await stack.sendWebhook("organization.deleted", { id: orgId });
    expect(res.status).toBe(200);
    await stack.worker.program.waitFor(
      `"documentId":"${id}","msg":"Document was deleted, processing stopped"`,
    );
    expect(stack.fakes.vectors(tenant)).toEqual([]);
    expect(await filesOf(tenant)).toEqual([]);
  }, 60_000);

  it("finishes a deletion that failed half way when Clerk sends it again", async () => {
    const { orgId, tenant } = await newWorkspace();
    stack.fakes.setFault("pinecone.delete", { status: 400, times: 1 });
    const send = () => stack.sendWebhook("organization.deleted", { id: orgId });
    expect((await send()).status).toBe(500);
    expect(await count("Organization", "id", tenant)).toBe(1);
    expect((await send()).status).toBe(200);
    expect(await count("Organization", "id", tenant)).toBe(0);
    expect(stack.fakes.vectors(tenant)).toEqual([]);
    expect(await filesOf(tenant)).toEqual([]);
  }, 60_000);

  it("removes a deleted user with their chats, but not the documents", async () => {
    const { userId, tenant, conversationId, orgId, documentId, admin } =
      await newWorkspace();
    stack.fakes.forget(userId);
    const send = () => stack.sendWebhook("user.deleted", { id: userId });
    expect((await send()).status).toBe(200);
    expect((await send()).status).toBe(200);
    expect(await count("User", "id", userId)).toBe(0);
    expect(await count("OrganizationMember", "userId", userId)).toBe(0);
    expect(await count("Conversation", "id", conversationId)).toBe(0);
    expect(await count("Message", "conversationId", conversationId)).toBe(0);

    const late = await stack.sendWebhook("user.updated", {
      id: userId,
      first_name: "Ann",
    });
    expect(late.status).toBe(200);
    // Their session token stays valid for up to a minute
    expect((await admin.call("GET", "/api/documents")).status).toBe(403);
    expect(await count("User", "id", userId)).toBe(0);

    const colleague = stack.as({ userId: `user_${randomUUID()}`, orgId });
    expect(await colleague.document(documentId)).toBeDefined();
    expect(await count("Document", "organizationId", tenant)).toBe(1);
  }, 60_000);

  it("applies profile, name and membership changes", async () => {
    const { userId, orgId, tenant } = await newWorkspace();
    await stack.sendWebhook("user.updated", {
      id: userId,
      first_name: "New",
      last_name: "Name",
      image_url: null,
      primary_email_address_id: "e1",
      email_addresses: [
        {
          id: "e1",
          email_address: `${userId}@new.test`,
          verification: { status: "verified" },
        },
      ],
    });
    await stack.sendWebhook("organization.updated", {
      id: orgId,
      name: "Renamed",
      slug: orgId.toLowerCase().replace("_", "-"),
    });
    const { rows } = await stack.sql.query(
      `SELECT u."firstName", u.email, o.name FROM "User" u, "Organization" o WHERE u.id = $1 AND o.id = $2`,
      [userId, tenant],
    );
    expect(rows[0]).toEqual({
      firstName: "New",
      email: `${userId}@new.test`,
      name: "Renamed",
    });

    const membership = {
      organization: { id: orgId },
      public_user_data: { user_id: userId },
      role: "org:member",
    };
    await stack.sendWebhook("organizationMembership.updated", membership);
    const role = await stack.sql.query(
      `SELECT role FROM "OrganizationMember" WHERE "userId" = $1`,
      [userId],
    );
    expect(role.rows).toEqual([{ role: "MEMBER" }]);
    await stack.sendWebhook("organizationMembership.deleted", membership);
    expect(await count("OrganizationMember", "userId", userId)).toBe(0);
  }, 60_000);
});
