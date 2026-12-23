import { describe, it, expect } from "vitest";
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
