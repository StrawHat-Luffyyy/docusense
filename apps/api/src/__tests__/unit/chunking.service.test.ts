import { describe, it, expect } from "vitest";
import { chunkingService } from "../../services/chunking.service.js";

describe("chunkingService.splitPages", () => {
  it("splits long pages into chunks of limited size", async () => {
    const chunks = await chunkingService.splitPages([
      "Hello world. ".repeat(200),
    ]);

    expect(chunks.length).toBeGreaterThan(1);
    for (const { content } of chunks) {
      expect(content.length).toBeGreaterThan(0);
      expect(content.length).toBeLessThanOrEqual(1000);
    }
  });

  it("keeps all of the text", async () => {
    const sentences = Array.from(
      { length: 50 },
      (_, i) => `Sentence number ${i + 1} with some content.`,
    );
    const chunks = await chunkingService.splitPages([sentences.join("\n")]);

    for (const sentence of sentences) {
      expect(chunks.some(({ content }) => content.includes(sentence))).toBe(
        true,
      );
    }
  });

  it("gives every chunk the number of its own page", async () => {
    const chunks = await chunkingService.splitPages([
      "alpha ".repeat(300),
      "bravo ".repeat(300),
      "charlie ".repeat(300),
    ]);

    const words = ["alpha", "bravo", "charlie"];
    expect(new Set(chunks.map((c) => c.pageNumber))).toEqual(
      new Set([1, 2, 3]),
    );
    for (const { content, pageNumber } of chunks) {
      expect(new Set(content.split(/\s+/))).toEqual(
        new Set([words[pageNumber! - 1]]),
      );
    }
  });

  it("skips empty pages without shifting later page numbers", async () => {
    const chunks = await chunkingService.splitPages([
      "one",
      "",
      " \n ",
      "four",
    ]);

    expect(chunks).toEqual([
      { content: "one", pageNumber: 1 },
      { content: "four", pageNumber: 4 },
    ]);
  });

  it("does not treat a form feed inside a page as a page break", async () => {
    const chunks = await chunkingService.splitPages(["before\fafter", "next"]);

    expect(chunks.map((c) => c.pageNumber)).toEqual([1, 2]);
  });

  it("returns nothing for a document without text", async () => {
    expect(await chunkingService.splitPages([])).toEqual([]);
    expect(await chunkingService.splitPages(["", ""])).toEqual([]);
  });
});
