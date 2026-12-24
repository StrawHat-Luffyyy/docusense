/**
 * Reads the text of one PDF. Runs in its own thread, started by pdf.service.ts,
 * because a hostile file can keep the parser busy forever.
 *
 * Node runs this file as it is during development and tests, so it may only
 * import packages.
 */
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import type PdfParse from "pdf-parse";

export type PdfFailure = "PASSWORD";
export type PdfResult =
  | { pages: string[]; unreadable: number }
  | { failure: PdfFailure | "TOO_LARGE" | "UNREADABLE"; detail?: string };

interface TextItem {
  str: string;
  transform: number[];
}

const require = createRequire(import.meta.url);
const pdfParse: typeof PdfParse = require("pdf-parse");

/**
 * Joins text items the way pdf-parse does by default: a new line starts
 * whenever the vertical position changes.
 */
function joinTextItems(items: TextItem[]): string {
  let lastY: number | undefined;
  let text = "";
  for (const item of items) {
    const y = item.transform[5];
    text += lastY === y || !lastY ? item.str : `\n${item.str}`;
    lastY = y;
  }
  // PostgreSQL cannot store NUL characters
  return text.replaceAll("\0", "");
}

async function readPdf(
  file: Uint8Array,
  maxPages: number,
  maxCharacters: number,
): Promise<PdfResult> {
  const pages: string[] = [];
  let characters = 0;

  // pdf-parse only returns one long text without page breaks, so the pages are
  // collected here. It skips a page that cannot be read without telling us.
  const { numpages } = await pdfParse(file as Buffer, {
    // The file states its own page count, so it can claim billions
    max: maxPages,
    pagerender: async (page) => {
      if (characters > maxCharacters) return "";
      const { items } = await page.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      const text = joinTextItems(items);
      characters += text.length;
      pages[page.pageNumber - 1] = text;
      return "";
    },
  });
  if (numpages > maxPages || characters > maxCharacters) {
    return { failure: "TOO_LARGE", detail: `${numpages} pages` };
  }
  return {
    pages: Array.from({ length: numpages }, (_, i) => pages[i] ?? ""),
    unreadable: numpages - Object.keys(pages).length,
  };
}

// Never turn `file` into a Buffer: this pdf.js reads `file.buffer` from its start,
// and small Buffers share that memory with other files.
const { file, maxPages, maxCharacters } = workerData as {
  file: Uint8Array;
  maxPages: number;
  maxCharacters: number;
};
let result: PdfResult;
try {
  result = await readPdf(file, maxPages, maxCharacters);
} catch (error) {
  result = {
    failure:
      (error as Error)?.name === "PasswordException"
        ? "PASSWORD"
        : "UNREADABLE",
    detail: String(error).slice(0, 500),
  };
}
parentPort!.postMessage(result);
