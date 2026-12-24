import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { readFileSync } from "fs";
import path from "path";
import type { Worker } from "worker_threads";
import { chunkingService } from "../../services/chunking.service.js";
import { readInThread } from "../../services/extract-thread.js";
import { extractPdfPages } from "../../services/pdf.service.js";
import { nestedFormsPdf, onePagePdf } from "../helpers/pdf.js";
import { makePdf } from "../helpers/textPdf.js";

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");
const samples = path.join(
  path.dirname(require.resolve("pdf-parse")),
  "test/data",
);
const sample = (name: string) => readFileSync(path.join(samples, name));

async function pagesOf(file: Buffer): Promise<string[]> {
  const result = await extractPdfPages(file);
  if ("failure" in result) throw new Error(JSON.stringify(result));
  return result.pages;
}

describe("extractPdfPages", () => {
  // The second file has form feeds inside its text, which are not page breaks
  it.each([
    {
      file: "01-valid.pdf",
      pageCount: 14,
      known: {
        1: "Trace-based Just-in-Time Type Specialization",
        8: "Because traces are in SSA form",
        10: "6.5  Calling External Functions",
        14: "not be interpreted as necessarily representing the official views",
      },
    },
    {
      file: "04-valid.pdf",
      pageCount: 5,
      known: {
        1: "2009; 39 (3): 361-365",
        3: "concentration  of  15  g/l.",
        4: "SAYGIN, Ö\n364",
        5: "References\n1.Palmer",
      },
    },
  ])(
    "finds known text of $file on the right page",
    async ({ file, pageCount, known }) => {
      const pages = await pagesOf(sample(file));
      const chunks = await chunkingService.splitPages(pages);

      expect(pages).toHaveLength(pageCount);
      for (const [page, text] of Object.entries(known)) {
        const found = chunks.filter((c) => c.content.includes(text));
        expect(new Set(found.map((c) => c.pageNumber))).toEqual(
          new Set([Number(page)]),
        );
      }
    },
  );

  it("gives the thread nothing but the file itself", async () => {
    // Small Buffers lie next to each other in memory that Node shares
    const other = Buffer.from("text of another tenant");
    const file = Buffer.from("own text");
    expect(file.buffer).toBe(other.buffer);

    const seen = await readInThread(
      "../__tests__/helpers/visible-memory.thread",
      { file },
      { heapMb: 64, buffersMb: 64, timeoutMs: 20_000 },
    );
    expect(seen).toEqual({ text: "own text" });
    expect(file.toString()).toBe("own text");
  });

  // Node puts Buffers under 4 KB next to each other in shared memory. pdf.js
  // reads from its start, so it returned the text of whichever file was there.
  it("never returns the text of another small file", async () => {
    for (let i = 0; i < 6; i++) {
      const file = makePdf([`First page of file ${i}`, "Second page"]);
      expect(file.length).toBeLessThan(4096);
      expect(await pagesOf(file)).toEqual([
        `First page of file ${i}`,
        "Second page",
      ]);
    }
  });

  it("keeps the line breaks pdf-parse makes by default", async () => {
    const file = sample("04-valid.pdf");
    const pages = await pagesOf(file);
    const { text } = await pdfParse(file);

    expect(pages.map((page) => `\n\n${page}`).join("")).toBe(text);
  });

  it.each([
    ["the text", { heapMb: 192, buffersMb: 200 }],
    ["the failure of a stopped thread", { heapMb: 192, buffersMb: 0 }],
    ["the failure of a full heap", { heapMb: 8, buffersMb: 200 }],
  ])(
    "returns %s only when the thread and its memory are gone",
    async (_name, limits) => {
      let thread: Worker | undefined;
      process.once("worker", (worker) => (thread = worker));
      const file = sample("04-valid.pdf");
      await readInThread(
        "extract-pdf.thread",
        { file, maxPages: 100, maxCharacters: 1_000_000 },
        { ...limits, timeoutMs: 60_000 },
      );
      // Node gives a thread this number when it has ended
      expect(thread?.threadId).toBe(-1);
    },
  );

  it("reports a damaged file", async () => {
    expect(await extractPdfPages(sample("03-invalid.pdf"))).toMatchObject({
      failure: "UNREADABLE",
    });
  });
});

describe("hostile PDFs", () => {
  /** How long the process could not do anything else while `work` ran. */
  async function longestPause(work: Promise<unknown>) {
    let last = Date.now();
    let longest = 0;
    const timer = setInterval(() => {
      longest = Math.max(longest, Date.now() - last);
      last = Date.now();
    }, 10);
    await work;
    clearInterval(timer);
    return longest;
  }

  it("refuses a small file that claims millions of pages", async () => {
    const file = onePagePdf("BT /F 1 Tf (hi) Tj ET", { pageCount: 3_000_000 });
    expect(file.length).toBeLessThan(1000);

    expect(await extractPdfPages(file)).toMatchObject({ failure: "TOO_LARGE" });
  }, 60_000);

  it("stops a file that unpacks to more memory than allowed", async () => {
    // 800 MB of spaces, about 800 KB as a file
    const file = onePagePdf(Buffer.alloc(800 * 1024 * 1024, " "));
    expect(file.length).toBeLessThan(1024 * 1024);

    const reading = extractPdfPages(file);
    expect(await longestPause(reading)).toBeLessThan(2000);
    expect(await reading).toEqual({ failure: "TOO_LARGE", detail: "buffers" });
  }, 60_000);

  it("stops a file that never finishes, and keeps the process free", async () => {
    const reading = readInThread(
      "extract-pdf.thread",
      { file: nestedFormsPdf(12), maxPages: 10, maxCharacters: 1e9 },
      { heapMb: 4096, buffersMb: 4096, timeoutMs: 3000 },
    );

    expect(await longestPause(reading)).toBeLessThan(2000);
    expect(await reading).toEqual({ failure: "TOO_LARGE", detail: "timeout" });
  }, 60_000);
});
