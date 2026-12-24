import { describe, it, expect } from "vitest";
import { readInProcess } from "../../services/extract-process.js";

const LIMITS = { heapMb: 64, buffersMb: 100, timeoutMs: 20_000 };
const run = (name: string, file: Buffer) =>
  readInProcess<Record<string, any>, never>(
    `../__tests__/helpers/${name}.thread`,
    { file },
    LIMITS,
  );

describe("readInProcess", () => {
  it("gives the reader nothing but the file itself", async () => {
    // Small Buffers lie next to each other in memory that Node shares
    const other = Buffer.from("text of another tenant");
    const file = Buffer.from("own text");
    expect(file.buffer).toBe(other.buffer);
    expect(process.env.GEMINI_API_KEY).toBeTruthy();

    const { text, env } = (await run("visible-memory", file)) as any;
    expect(text).toBe("own text");
    expect(env.join()).not.toMatch(/KEY|SECRET|URL|TOKEN|SALT/i);
    expect(other.toString()).toBe("text of another tenant");
  });

  it("passes on a large file whole and frees its memory here", async () => {
    const file = Buffer.alloc(40 * 1024 * 1024, "a");
    file.write("start");
    file.write("end", file.length - 3);
    const { text } = (await run("visible-memory", file)) as any;
    expect(text).toHaveLength(40 * 1024 * 1024);
    expect(text.startsWith("starta") && text.endsWith("aend")).toBe(true);
    expect(file.buffer.byteLength).toBe(0);
  }, 30_000);

  // In a thread alone this ended the worker with all of its other jobs
  it("survives a file that makes Node give up", async () => {
    expect(await run("full-heap", Buffer.from("x"))).toEqual({
      failure: "TOO_LARGE",
      detail: "heap",
    });
  }, 30_000);

  it("does not blame the file when the process was killed", async () => {
    await expect(run("killed", Buffer.from("x"))).rejects.toThrow(
      "Reading a file ended with",
    );
  });
});
