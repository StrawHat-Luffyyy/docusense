import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FILE_TYPES } from "../../services/extract.types.js";
import { makeDocx } from "../helpers/docx.js";
import { makePdf } from "../helpers/textPdf.js";
import { settingsFromEnv, startStack, type Stack } from "./stack.js";

const settings = settingsFromEnv();

const HANDBOOK = [
  "Employee handbook of the Acme company. Welcome to the team.",
  "Vacation policy. Every employee gets 27 vacation days per year.",
  "Travel policy. Hotels are reimbursed up to 140 euros per night.",
];

describe.skipIf(!settings)("the life of a document", () => {
  let stack: Stack;
  beforeAll(async () => {
    stack = await startStack(settings!);
    // The files share one database, so each waits for the ones before it
  }, 600_000);
  afterAll(() => stack?.stop());

  const filesOf = async (tenant: string) =>
    (await stack.s3.list()).filter((key) => key.includes(tenant));

  it.each([
    {
      filename: "handbook.pdf",
      type: FILE_TYPES.pdf,
      file: () => makePdf(HANDBOOK),
      page: 2,
      shownAs: "application/pdf",
      disposition: "inline",
    },
    {
      filename: "handbook.docx",
      type: FILE_TYPES.docx,
      file: () => makeDocx(HANDBOOK),
      page: null,
      shownAs: FILE_TYPES.docx,
      disposition: "attachment",
    },
    {
      filename: "handbook.txt",
      type: FILE_TYPES.txt,
      file: () => Buffer.from(HANDBOOK.join("\n\n")),
      page: null,
      shownAs: "text/plain; charset=utf-8",
      disposition: "inline",
    },
  ])(
    "$filename: upload, ask, open, share, revoke, delete, nothing left",
    async ({ filename, type, file, page, shownAs, disposition }) => {
      const person = stack.as({
        userId: "user_admin",
        orgId: `org_${filename}`,
        orgRole: "org:admin",
      });
      const content = file();
      const id = await person.index(filename, type, content);
      const { rows } = await stack.sql.query(
        `SELECT "organizationId" AS tenant, "storageKey" AS key FROM "Document" WHERE id = $1`,
        [id],
      );
      const { tenant, key } = rows[0];

      const document = await person.document(id);
      expect(document).toMatchObject({
        status: "INDEXED",
        processingError: null,
        pageCount: page ? 3 : null,
        chunkCount: page ? 3 : 1,
      });
      expect(stack.fakes.vectors(tenant, id)).toHaveLength(document.chunkCount);
      expect(await filesOf(tenant)).toEqual([key]);

      const answer = await person.ask("How many vacation days do I get?");
      expect(answer.isDone).toBe(true);
      expect(answer.text).toContain("27 vacation days");
      expect(answer.text).toContain("[1]");
      expect(answer.citations![0]).toMatchObject({
        documentId: id,
        documentName: filename,
        pageNumber: page,
      });

      const opened = await person.call("GET", `/api/documents/${id}/file`);
      expect(opened.status).toBe(200);
      const download = await fetch(opened.body.url);
      expect(download.status).toBe(200);
      expect(download.headers.get("content-type")).toBe(shownAs);
      expect(download.headers.get("content-disposition")).toContain(
        `${disposition}; filename="${filename}"`,
      );
      expect(Buffer.from(await download.arrayBuffer())).toEqual(content);

      const shared = await person.call("PATCH", `/api/documents/${id}/share`, {
        isPublic: true,
      });
      const link = `${stack.apiUrl}/api/public/documents/${shared.body.document.sharingToken}`;
      const publicPage = (await (await fetch(link)).json()) as any;
      expect(publicPage.document).toMatchObject({
        filename,
        includesFile: true,
      });
      expect(JSON.stringify(publicPage)).not.toContain(tenant);
      const publicFile = (await (await fetch(`${link}/file`)).json()) as any;
      expect(
        Buffer.from(await (await fetch(publicFile.url)).arrayBuffer()),
      ).toEqual(content);

      await person.call("PATCH", `/api/documents/${id}/share`, {
        isPublic: false,
      });
      expect((await fetch(link)).status).toBe(404);
      expect((await fetch(`${link}/file`)).status).toBe(404);

      const removed = await person.call("DELETE", `/api/documents/${id}`);
      expect(removed.status).toBe(200);
      expect(await person.document(id)).toBeUndefined();
      expect((await fetch(opened.body.url)).status).toBe(404);
      expect(stack.fakes.vectors(tenant)).toEqual([]);
      expect(await filesOf(tenant)).toEqual([]);
      const left = await stack.sql.query(
        `SELECT (SELECT count(*)::int FROM "Document") AS documents,
                (SELECT count(*)::int FROM "DocumentChunk") AS chunks,
                (SELECT "documentCount" FROM "TenantUsage" WHERE "tenantId" = $1) AS counted`,
        [tenant],
      );
      expect(left.rows[0]).toEqual({ documents: 0, chunks: 0, counted: 0 });

      // The saved chat no longer shows text of the deleted file as a source
      const saved = await person.call(
        "GET",
        `/api/conversations/${answer.conversationId}`,
      );
      expect(saved.body.conversation.messages[1].citations[0]).toMatchObject({
        contentPreview: "",
        isDeleted: true,
      });
    },
    60_000,
  );
});
