import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { readFileSync } from "fs";
import path from "path";
import { chunkingService } from "../../services/chunking.service.js";
import { extractPdfPages } from "../../services/pdf.service.js";

const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");
const samples = path.join(
  path.dirname(require.resolve("pdf-parse")),
  "test/data",
);
const sample = (name: string) => readFileSync(path.join(samples, name));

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
      const pages = await extractPdfPages(sample(file));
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

  it("keeps the line breaks pdf-parse makes by default", async () => {
    const file = sample("04-valid.pdf");
    const pages = await extractPdfPages(file);
    const { text } = await pdfParse(file);

    expect(pages.map((page) => `\n\n${page}`).join("")).toBe(text);
  });

  it("throws for a damaged file", async () => {
    await expect(extractPdfPages(sample("03-invalid.pdf"))).rejects.toThrow();
  });
});
