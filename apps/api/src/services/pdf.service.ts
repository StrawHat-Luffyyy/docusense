import { logger } from "../utils/logger.js";
import type { PdfFailure, PdfResult } from "./extract-pdf.thread.js";
import { readInProcess } from "./extract-process.js";
import type { ThreadFailure } from "./extract-thread.js";

/** 1,000 pages of text need less than 128 MB of heap */
const PDF_LIMITS = { heapMb: 192, buffersMb: 200, timeoutMs: 120_000 };
/** Twice the number of chunks a document may have */
const MAX_PAGES = 10_000;
/** More than a document may have. Only keeps the result small */
const MAX_CHARACTERS = 10_000_000;

/** Returns the text of every page. `pages[0]` is page 1. */
export async function extractPdfPages(
  file: Buffer,
): Promise<{ pages: string[] } | ThreadFailure<PdfFailure>> {
  const result = await readInProcess<PdfResult, PdfFailure>(
    "extract-pdf.thread",
    { file, maxPages: MAX_PAGES, maxCharacters: MAX_CHARACTERS },
    PDF_LIMITS,
  );
  if ("failure" in result) return result;

  const { pages, unreadable } = result;
  if (unreadable > 0) {
    logger.warn(
      { unreadable, numpages: pages.length },
      "Some PDF pages could not be read",
    );
  }
  return { pages };
}
