import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import { randomUUID } from "crypto";

const mocks = vi.hoisted(() => ({ auth: vi.fn() }));
vi.mock("@clerk/express", () => ({
  clerkMiddleware: () => (_req: any, _res: any, next: any) => next(),
  getAuth: mocks.auth,
  clerkClient: {},
}));
vi.mock("../../config/database.js", async () => {
  const { createFakeDb } = await import("../helpers/fakeDb.js");
  const fake = createFakeDb();
  return { db: fake.db, fake, withRetry: (fn: () => unknown) => fn() };
});
// Not ready: the limiter uses its in-memory window
vi.mock("../../config/redis.js", () => ({
  redis: { status: "end" },
  getRedisConnectionOptions: () => ({}),
}));
vi.mock("../../queues/ingestion.queue.js", () => ({
  enqueueDocumentProcessing: vi.fn(),
}));

const { createApp } = await import("../../app.js");
const { db, fake } = (await import("../../config/database.js")) as any;
const { resetMemoryFallbackStore } =
  await import("../../middleware/rateLimit.middleware.js");
// The real service: signing a URL is local, only the size check needs storage
const { s3Service } = await import("../../services/s3.service.js");
const app = createApp();

const DOC = randomUUID();
const TOKEN = "a".repeat(64);
const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const signIn = (org = "a", orgRole = "org:member") =>
  mocks.auth.mockReturnValue({
    userId: `user_${org}`,
    orgId: `org_${org}`,
    orgRole,
  });
const signOut = () => mocks.auth.mockReturnValue({});

const seedDocument = (over: Record<string, unknown> = {}) =>
  fake.seed("document", {
    id: DOC,
    organizationId: "tenant-a",
    filename: "report.pdf",
    mimeType: "application/pdf",
    sizeBytes: 1000,
    storageKey: `tenant-a/documents/${DOC}/report.pdf`,
    status: "INDEXED",
    shareIncludesFile: false,
    ...over,
  });
const seedLink = (over: Record<string, unknown> = {}) =>
  seedDocument({
    isPublic: true,
    sharingToken: TOKEN,
    sharedAt: new Date(),
    shareIncludesFile: true,
    ...over,
  });

const getFile = (query = "") =>
  request(app).get(`/api/documents/${DOC}/file${query}`);
const getShared = (query = "") =>
  request(app).get(`/api/public/documents/${TOKEN}/file${query}`);
const getDetails = () => request(app).get(`/api/public/documents/${TOKEN}`);
const share = (isPublic: boolean) =>
  request(app).patch(`/api/documents/${DOC}/share`).send({ isPublic });

/** What storage will answer with, as signed into the URL. */
const served = (url: string) => {
  const { searchParams, pathname } = new URL(url);
  return {
    key: decodeURIComponent(pathname),
    type: searchParams.get("response-content-type"),
    disposition: searchParams.get("response-content-disposition")!,
    lifetime: searchParams.get("X-Amz-Expires"),
  };
};

const getObjectSize = vi.spyOn(s3Service, "getObjectSize");

beforeEach(() => {
  vi.clearAllMocks();
  fake.reset();
  resetMemoryFallbackStore();
  for (const org of ["a", "b"]) {
    fake.seed("user", { id: `user_${org}`, email: `${org}@example.com` });
    fake.seed("organization", {
      id: `tenant-${org}`,
      clerkOrgId: `org_${org}`,
      slug: org,
      name: org,
    });
  }
  getObjectSize.mockResolvedValue(1000);
  signIn();
});

describe("GET /api/documents/:id/file", () => {
  it("gives a member a five minute URL that is not cached", async () => {
    seedDocument();
    const res = await getFile();
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      url: expect.any(String),
      filename: "report.pdf",
      mimeType: "application/pdf",
      expiresAt: expect.any(String),
    });
    const left = new Date(res.body.expiresAt).getTime() - Date.now();
    expect(left).toBeGreaterThan(290_000);
    expect(left).toBeLessThanOrEqual(300_000);
    const file = served(res.body.url);
    expect(file.key).toContain(`tenant-a/documents/${DOC}/report.pdf`);
    expect(file.type).toBe("application/pdf");
    expect(file.disposition).toMatch(/^inline;/);
    expect(file.lifetime).toBe("300");
  });

  it("answers another tenant exactly as for an unknown id, before touching storage", async () => {
    seedDocument();
    signIn("b", "org:admin");
    const other = await getFile();
    const unknown = await request(app).get(
      `/api/documents/${randomUUID()}/file`,
    );
    expect(other.status).toBe(404);
    expect(other.body).toEqual(unknown.body);
    expect(getObjectSize).not.toHaveBeenCalled();
  });

  it("needs a session, an organization and a valid id", async () => {
    seedDocument();
    expect((await request(app).get("/api/documents/abc/file")).status).toBe(
      400,
    );
    mocks.auth.mockReturnValue({ userId: "user_a" });
    expect((await getFile()).status).toBe(403);
    signOut();
    expect((await getFile()).status).toBe(401);
  });

  it.each([
    ["PENDING", 404],
    ["DELETED", 404],
    ["PROCESSING", 200],
    ["FAILED", 200],
  ])("a %s document answers %i", async (status, expected) => {
    seedDocument({ status });
    expect((await getFile()).status).toBe(expected);
  });

  it("says so when the file is gone from storage", async () => {
    seedDocument({ status: "FAILED" });
    getObjectSize.mockResolvedValue(null);
    const res = await getFile();
    expect(res.status).toBe(404);
    expect(res.body.code).toBe("FILE_MISSING");
  });

  it("is rate limited per tenant", async () => {
    seedDocument();
    for (let i = 0; i < 120; i++) await getFile();
    expect((await getFile()).status).toBe(429);
    signIn("b");
    expect((await getFile()).status).toBe(404);
  });
});

describe("how files are served", () => {
  it.each([
    ["application/pdf", "a.pdf", "application/pdf", "inline"],
    ["text/plain", "a.txt", "text/plain; charset=utf-8", "inline"],
    [DOCX, "a.docx", DOCX, "attachment"],
    ["text/html", "a.html", "application/octet-stream", "attachment"],
    ["image/svg+xml", "a.svg", "application/octet-stream", "attachment"],
  ])("%s", async (mimeType, filename, type, disposition) => {
    seedDocument({ mimeType, filename });
    const file = served((await getFile()).body.url);
    expect(file.type).toBe(type);
    expect(file.disposition.split(";")[0]).toBe(disposition);
  });

  it("?download=1 makes it an attachment", async () => {
    seedDocument();
    const file = served((await getFile("?download=1")).body.url);
    expect(file.disposition).toBe(
      `attachment; filename="report.pdf"; filename*=UTF-8''report.pdf`,
    );
  });

  it.each([
    [
      `a".pdf"; filename="evil.html`,
      `a_.pdf_; filename=_evil.html.pdf`,
      "a%22.pdf%22%3B%20filename%3D%22evil.html.pdf",
    ],
    [
      "a\r\nSet-Cookie: x=1.pdf",
      "a__Set-Cookie: x=1.pdf",
      "a__Set-Cookie%3A%20x%3D1.pdf",
    ],
    ["r\u00e9s \u65e5.pdf", "r_s _.pdf", "r%C3%A9s%20%E6%97%A5.pdf"],
    [
      "it's (1)*%41\\.pdf",
      "it's (1)*_41_.pdf",
      "it%27s%20%281%29%2A%2541%5C.pdf",
    ],
    ["\u202Efdp.exe", "_fdp.exe.pdf", "_fdp.exe.pdf"],
    ["\uD800.pdf", "_.pdf", "_.pdf"],
  ])("makes the name %j safe", async (filename, ascii, encoded) => {
    seedDocument({ filename });
    const res = await getFile();
    expect(res.status).toBe(200);
    expect(served(res.body.url).disposition).toBe(
      `inline; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    );
  });
});

describe("public links", () => {
  it("opens the file for anyone while it is shared", async () => {
    seedLink();
    signOut();
    expect((await getDetails()).body.document.includesFile).toBe(true);
    const res = await getShared();
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body).sort()).toEqual([
      "expiresAt",
      "filename",
      "mimeType",
      "url",
    ]);
    expect(served(res.body.url).disposition).toMatch(/^inline;/);
    const download = await getShared("?download=1");
    expect(served(download.body.url).disposition).toMatch(/^attachment;/);
  });

  it("an older link keeps showing only details until it is shared again", async () => {
    seedLink({ shareIncludesFile: false });
    const before = await getDetails();
    expect(before.status).toBe(200);
    expect(before.body.document.includesFile).toBe(false);
    expect(before.body.document).not.toHaveProperty("shareIncludesFile");
    expect((await getShared()).status).toBe(404);

    expect((await share(true)).status).toBe(403); // a member may not
    expect((await getShared()).status).toBe(404);

    signIn("a", "org:admin");
    expect((await share(true)).body.document).toEqual({
      id: DOC,
      isPublic: true,
      sharingToken: TOKEN, // the same link
      shareIncludesFile: true,
    });
    expect((await getShared()).status).toBe(200);
  });

  it("turning sharing off stops new URLs at once, and the old link stays dead", async () => {
    seedLink();
    signIn("a", "org:admin");
    expect((await share(false)).body.document).toEqual({
      id: DOC,
      isPublic: false,
      sharingToken: null,
      shareIncludesFile: false,
    });
    expect((await getShared()).status).toBe(404);
    expect((await getDetails()).status).toBe(404);

    const again = await share(true);
    expect(again.body.document.sharingToken).not.toBe(TOKEN);
    expect((await getShared()).status).toBe(404);
  });

  it.each(["PENDING", "DELETED"])(
    "does not open a %s document",
    async (status) => {
      seedLink({ status });
      expect((await getShared()).status).toBe(404);
      const details = await getDetails();
      expect(details.body.document?.includesFile ?? false).toBe(false);
    },
  );

  it("does not open a file when sharing is off but the token remains", async () => {
    seedLink({ isPublic: false });
    expect((await getShared()).status).toBe(404);
  });

  it("is rate limited per address", async () => {
    seedLink();
    for (let i = 0; i < 60; i++) await getShared();
    expect((await getShared()).status).toBe(429);
  });
});

describe("names with letters of any script", () => {
  it.each([
    ["\u00dcbersicht 2024 (neu).pdf", "\u00dcbersicht 2024 (neu).pdf"],
    ["U\u0308bersicht.pdf", "\u00dcbersicht.pdf"],
    [
      "\u0930\u093f\u092a\u094b\u0930\u094d\u091f <b>.pdf",
      "\u0930\u093f\u092a\u094b\u0930\u094d\u091f <b>.pdf",
    ],
    ["../../etc\\passwd.pdf", ".._.._etc_passwd.pdf"],
    ["a\r\nX: 1\u2028\u0000.pdf", "a__X: 1__.pdf"],
    ["\u202Efdp.exe\uD800", "_fdp.exe_"],
    ["..", "_"],
    ["a\u200B\u2060\uFEFFb\u{E0041}.pdf", "a___b_.pdf"],
    ["\u0928\u094d\u200d\u092f.pdf", "\u0928\u094d\u200d\u092f.pdf"],
    ["\u200C\u200D \u3164", "_"],
    // Longer once normalised, and cut in the middle of a character
    [`${"a".repeat(252)}\u{1D15E}`, `${"a".repeat(252)}\u{1D157}_`],
  ])("keeps what is harmless in %j", async (filename, shown) => {
    const upload = await request(app)
      .post("/api/documents/upload/init")
      .send({ filename, contentType: "application/pdf", sizeBytes: 1000 });
    expect(upload.status).toBe(200);
    const { documentId, storageKey } = upload.body;
    expect(storageKey).toMatch(/^[\w./-]+$/);
    expect(storageKey.split("/")).toHaveLength(5);

    await db.document.update({
      where: { id: documentId },
      data: {
        status: "INDEXED",
        isPublic: true,
        sharingToken: TOKEN,
        sharedAt: new Date(),
        shareIncludesFile: true,
      },
    });
    const list = await request(app).get("/api/documents");
    expect(list.body.documents[0].filename).toBe(shown);
    signOut();
    expect((await getDetails()).body.document.filename).toBe(shown);
    const { disposition } = served((await getShared()).body.url);
    expect(disposition).toMatch(/^[\x20-\x7e]+$/);
    const [, encoded] = disposition.split("filename*=UTF-8''");
    expect(decodeURIComponent(encoded)).toBe(
      shown.endsWith(".pdf") ? shown : `${shown}.pdf`,
    );
  });
});
