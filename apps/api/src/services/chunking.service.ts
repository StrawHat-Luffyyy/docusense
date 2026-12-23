import { logger } from "../utils/logger.js";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import type { ChunkWithPage } from "../types/citation.js";

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 200;
const SEPARATORS = ["\n\n", "\n", " ", ""];

export const chunkingService = {
  /**
   * Splits page texts into overlapping chunks. `pages[0]` is page 1.
   *
   * Pages are split one at a time, so a chunk never spans two pages and its
   * page number is always exact. Empty pages produce no chunks. Files without
   * pages come as one text, and their chunks have no page number.
   */
  async splitPages(
    pages: string[],
    { hasPageNumbers = true } = {},
  ): Promise<ChunkWithPage[]> {
    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: CHUNK_SIZE,
      chunkOverlap: CHUNK_OVERLAP,
      separators: SEPARATORS,
    });

    const results: ChunkWithPage[] = [];
    for (const [pageIndex, page] of pages.entries()) {
      const contents = await splitter.splitText(page.trim());
      for (const content of contents) {
        results.push({
          content,
          pageNumber: hasPageNumbers ? pageIndex + 1 : null,
        });
      }
    }

    logger.info(
      `Generated ${results.length} chunks across ${pages.length} pages`,
    );
    return results;
  },
};
