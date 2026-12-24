import { createServer, type Server, type ServerResponse } from "http";
import type { AddressInfo } from "net";
import { Readable } from "stream";
import { S3Client } from "@aws-sdk/client-s3";
import { afterEach, describe, it, expect, vi } from "vitest";
import { s3Service } from "../../services/s3.service.js";

describe("createPresignedPutUrl", () => {
  // Signing is local, so this needs no network
  const sign = async (type: string, size: number) =>
    new URL(await s3Service.createPresignedPutUrl("key", type, size))
      .searchParams;

  it("signs the size and the type of the upload", async () => {
    const params = await sign("application/pdf", 1234);
    expect(params.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host",
    );
  });

  it("carries no checksum, which would be that of an empty file", async () => {
    const params = await sign("application/pdf", 1234);
    expect([...params.keys()].join()).not.toMatch(/checksum/i);
  });
});

describe("getObjectBuffer", () => {
  afterEach(() => vi.restoreAllMocks());

  const answer = (parts: string[], ContentLength: number) =>
    vi.spyOn(S3Client.prototype, "send").mockImplementation(async () => ({
      Body: Readable.from(parts.map((part) => Buffer.from(part))),
      ContentLength,
    }));

  it("puts the parts of a file together", async () => {
    answer(["one ", "two ", "three"], 13);
    expect((await s3Service.getObjectBuffer("key")).toString()).toBe(
      "one two three",
    );
  });

  it("does not take a part of a file for the whole", async () => {
    answer(["one "], 13);
    await expect(s3Service.getObjectBuffer("key")).rejects.toThrow("cut off");
  });
});

describe("storage that stops answering", () => {
  let server: Server | undefined;
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
    server?.closeAllConnections();
    server?.close();
  });

  it.each([
    ["before the headers", () => {}, "getObjectBuffer"],
    ["when asked for the size", () => {}, "getObjectSize"],
    [
      "in the middle of a file",
      (res: ServerResponse) => {
        res.writeHead(200, { "content-length": "100" });
        res.write("only the start");
      },
      "getObjectBuffer",
    ],
  ] as const)("does not wait forever, %s", async (_name, reply, method) => {
    server = createServer((_req, res) => reply(res));
    await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
    const { port } = server.address() as AddressInfo;
    vi.stubEnv("AWS_S3_ENDPOINT", `http://127.0.0.1:${port}`);
    vi.resetModules();
    const { s3Service } = await import("../../services/s3.service.js");
    const timeout = AbortSignal.timeout;
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() =>
      timeout.call(AbortSignal, 300),
    );

    await expect(s3Service[method]("key")).rejects.toThrow(/abort/i);
  });
});
