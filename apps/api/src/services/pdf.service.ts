import { createRequire } from "module";
import type PdfParse from "pdf-parse";
import { logger } from "../utils/logger.js";

const require = createRequire(import.meta.url);
const pdfParse: typeof PdfParse = require("pdf-parse");

interface TextItem {
  str: string;
  transform: number[];
}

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

/** Returns the text of every page. `pages[0]` is page 1. */
export async function extractPdfPages(file: Buffer): Promise<string[]> {
  const pages: string[] = [];

  // pdf-parse only returns one long text without page breaks, so the pages are
  // collected here. It skips a page that cannot be read without telling us.
  const { numpages } = await pdfParse(file, {
    pagerender: async (page) => {
      const { items } = await page.getTextContent({
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      });
      pages[page.pageNumber - 1] = joinTextItems(items);
      return "";
    },
  });

  const allPages = Array.from({ length: numpages }, (_, i) => pages[i] ?? "");
  const unreadable = numpages - Object.keys(pages).length;
  if (unreadable > 0) {
    logger.warn({ unreadable, numpages }, "Some PDF pages could not be read");
  }
  return allPages;
}
