import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import { FILE_TYPES } from "../../services/extract.types.js";
import {
  settingsFromEnv,
  startStack,
  until,
  type Person,
  type Stack,
} from "./stack.js";

const settings = settingsFromEnv();

describe.skipIf(!settings)("chats and usage", () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack(settings!);
    // The files share one database, so each waits for the ones before it
  }, 600_000);
  afterAll(() => stack?.stop());

  /** A new workspace with two indexed documents */
  const newWorkspace = async () => {
    const orgId = `org_${randomUUID()}`;
    const ann = stack.as({ userId: "user_ann", orgId, orgRole: "org:admin" });
    const vacation = await ann.index(
      "vacation.txt",
      FILE_TYPES.txt,
      Buffer.from("Every employee gets 27 vacation days per year."),
    );
    const travel = await ann.index(
      "travel.txt",
      FILE_TYPES.txt,
      Buffer.from("Hotels are reimbursed up to 140 euros per night."),
    );
    const { rows } = await stack.sql.query(
      `SELECT id FROM "Organization" WHERE "clerkOrgId" = $1`,
      [orgId],
    );
    return { orgId, tenant: rows[0].id as string, ann, vacation, travel };
  };
  const messagesOf = async (person: Person, id: string) => {
    const { body } = await person.call("GET", `/api/conversations/${id}`);
    return body.conversation.messages as any[];
  };
  const queryCount = async (person: Person) =>
    (await person.call("GET", "/api/usage")).body.usage.queryCount;
  const setUsage = (tenant: string, count: number, period = "now()") =>
    stack.sql.query(
      `UPDATE "TenantUsage" SET "queryCount" = $2, "periodStart" = date_trunc('month', ${period}) WHERE "tenantId" = $1`,
      [tenant, count],
    );

  it("saves a chat, understands a follow-up and keeps the order", async () => {
    const { ann, orgId, vacation } = await newWorkspace();
    const first = await ann.ask("How many vacation days do I get?");
    expect(first.events[0]).toEqual({ conversationId: first.conversationId });
    expect(first.citations![0].documentId).toBe(vacation);

    // Finds nothing without the first question
    const second = await ann.ask("And how many per year?", {
      conversationId: first.conversationId,
    });
    expect(second.isDone).toBe(true);
    expect(second.conversationId).toBe(first.conversationId);
    expect(second.citations![0].documentId).toBe(vacation);

    const messages = await messagesOf(ann, first.conversationId!);
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ["USER", "How many vacation days do I get?"],
      ["ASSISTANT", first.text],
      ["USER", "And how many per year?"],
      ["ASSISTANT", second.text],
    ]);
    expect(messages[1].citations).toEqual(first.citations);

    const other = await ann.ask("What do hotels cost?");
    const list = await ann.call("GET", "/api/conversations");
    expect(list.body.conversations.map((c: any) => c.id)).toEqual([
      other.conversationId,
      first.conversationId,
    ]);

    // Private to one user in one organization
    const url = `/api/conversations/${first.conversationId}`;
    for (const someone of [
      stack.as({ userId: "user_bob", orgId, orgRole: "org:admin" }),
      stack.as({ userId: "user_ann", orgId: "org_elsewhere" }),
    ]) {
      expect((await someone.call("GET", url)).status).toBe(404);
      expect((await someone.call("DELETE", url)).status).toBe(404);
    }
    expect((await ann.call("DELETE", url)).status).toBe(200);
    expect((await ann.call("GET", url)).status).toBe(404);
  }, 60_000);

  it("keeps questions and answers together when several are asked at once", async () => {
    const { ann } = await newWorkspace();
    const { conversationId } = await ann.ask("How many vacation days?");
    const questions = Array.from({ length: 12 }, (_, i) => `Hotels ${i}?`);
    const answers = await Promise.all(
      questions.map((q) => ann.ask(q, { conversationId })),
    );
    expect(answers.every((a) => a.isDone)).toBe(true);

    const messages = await messagesOf(ann, conversationId!);
    expect(messages).toHaveLength(26);
    expect(messages.map((m) => m.role)).toEqual(
      Array.from({ length: 13 }, () => ["USER", "ASSISTANT"]).flat(),
    );
  }, 60_000);

  it("limits a chat to its documents, and never says whose others are", async () => {
    const { ann, travel } = await newWorkspace();
    const elsewhere = await newWorkspace();
    const scoped = await ann.ask("How many vacation days?", {
      documentIds: [travel],
    });
    expect(scoped.citations!.map((c) => c.documentId)).toEqual([travel]);

    const [foreign, unknown] = await Promise.all(
      [elsewhere.vacation, randomUUID()].map((id) =>
        ann.ask("Vacation?", { documentIds: [id] }),
      ),
    );
    expect(foreign.status).toBe(409);
    expect(foreign).toEqual(unknown);
  }, 60_000);

  it("never answers more questions than the limit, also in parallel", async () => {
    const { ann, tenant } = await newWorkspace();
    await ann.ask("Vacation?");
    await setUsage(tenant, 95);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => ann.ask("Vacation?")),
    );
    expect(results.filter((r) => r.isDone)).toHaveLength(5);
    const refused = results.filter((r) => r.status === 429);
    expect(refused).toHaveLength(15);
    expect(refused[0].body.code).toBe("QUERY_LIMIT");
    expect(await queryCount(ann)).toBe(100);

    // A new month starts at zero
    await setUsage(tenant, 100, "now() - interval '1 month'");
    expect(await queryCount(ann)).toBe(0);
    expect((await ann.ask("Vacation?")).isDone).toBe(true);
    expect(await queryCount(ann)).toBe(1);
  }, 60_000);

  it("limits a person across workspaces, and counts nothing for a refused question", async () => {
    const [one, two] = await Promise.all([newWorkspace(), newWorkspace()]);
    const userId = `user_${randomUUID()}`;
    const inOne = stack.as({ userId, orgId: one.orgId });
    const inTwo = stack.as({ userId, orgId: two.orgId });
    await inOne.ask("Vacation?");
    await stack.sql.query(
      `UPDATE "UserUsage" SET "queryCount" = 95 WHERE "userId" = $1`,
      [userId],
    );
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        (i % 2 ? inOne : inTwo).ask("Vacation?"),
      ),
    );
    expect(results.filter((r) => r.isDone)).toHaveLength(5);
    const refused = results.filter((r) => r.status === 429);
    expect(refused).toHaveLength(15);
    expect(refused[0].body.code).toBe("USER_QUERY_LIMIT");
    // The workspaces only paid for the answers, and others can go on
    const counts = await Promise.all([queryCount(inOne), queryCount(inTwo)]);
    expect(counts[0] + counts[1]).toBe(1 + 5);
    expect((await one.ann.ask("Vacation?")).isDone).toBe(true);
  }, 60_000);

  it("gives a question back when no answer came", async () => {
    const { ann } = await newWorkspace();
    const overloaded = await ann.ask("Vacation? #overloaded");
    expect(overloaded).toMatchObject({
      status: 503,
      body: { code: "AI_OVERLOADED" },
    });
    const noAnswer = await ann.ask("Vacation? #noanswer");
    expect(noAnswer).toMatchObject({
      status: 502,
      body: { code: "NO_ANSWER" },
    });
    expect(await queryCount(ann)).toBe(0);
    const list = await ann.call("GET", "/api/conversations");
    expect(list.body.conversations).toEqual([]);
  }, 60_000);

  it("keeps the half of an answer that broke off", async () => {
    const { ann } = await newWorkspace();
    const broken = await ann.ask("How many vacation days? #broken");
    expect(broken.isDone).toBe(false);
    expect(broken.events.at(-1)).toEqual({
      code: "CHAT_FAILED",
      error: "Something went wrong while answering. Please try again.",
    });
    const messages = await messagesOf(ann, broken.conversationId!);
    expect(messages[1].content).toBe(broken.text);
    expect(await queryCount(ann)).toBe(1);
  }, 60_000);

  it("stops and saves when the reader leaves in the middle", async () => {
    const { ann } = await newWorkspace();
    const reader = new AbortController();
    let conversationId = "";
    await expect(
      ann.ask("How many vacation days? #hang", {
        signal: reader.signal,
        onEvent: (event) => {
          conversationId ||= event.conversationId;
          if (event.text) setTimeout(() => reader.abort(), 200);
        },
      }),
    ).rejects.toThrow("abort");

    const messages = await until(async () => {
      const { body } = await ann.call(
        "GET",
        `/api/conversations/${conversationId}`,
      );
      return body.conversation?.messages;
    }, 5_000);
    expect(messages).toHaveLength(2);
    expect(messages[1].content).toContain("According to");

    // And the chat goes on
    const next = await ann.ask("How many vacation days?", { conversationId });
    expect(next.isDone).toBe(true);
    expect(await messagesOf(ann, conversationId)).toHaveLength(4);
  }, 60_000);
});
