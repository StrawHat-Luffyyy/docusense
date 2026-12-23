import { createServer } from "http";
import type { AddressInfo } from "net";
import { randomBytes } from "crypto";
import { describe, it, expect, vi } from "vitest";
import { UnrecoverableError } from "bullmq";
import { extractText } from "../../services/extract.service.js";
import { FILE_TYPES } from "../../services/extract.types.js";
import { documentXml, makeDocx, makeZip, paragraph } from "../helpers/docx.js";

const read = async (file: Buffer, type: keyof typeof FILE_TYPES) => {
  const { pages, hasPageNumbers } = await extractText(file, FILE_TYPES[type]);
  expect(hasPageNumbers).toBe(type === "pdf");
  expect(pages).toHaveLength(1);
  return pages[0];
};

/** The message a user sees. Also checks that the job would not be retried. */
const failure = async (file: Buffer, type: keyof typeof FILE_TYPES) => {
  const error = await extractText(file, FILE_TYPES[type]).then(
    () => expect.unreachable("the file should be refused"),
    (reason) => reason,
  );
  expect(error).toBeInstanceOf(UnrecoverableError);
  return error.message as string;
};

const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"),
  randomBytes(200),
]);

describe("Word files", () => {
  it("reads paragraphs, tables and special characters", async () => {
    const cell = (text: string) => `<w:tc>${paragraph(text)}</w:tc>`;
    const file = makeDocx([], {
      "word/document.xml": {
        data: documentXml(
          `${paragraph("Größe &amp; Preis 你好")}<w:tbl><w:tr>${cell("Total")}${cell("42")}</w:tr></w:tbl>`,
        ),
      },
    });
    expect(await read(file, "docx")).toBe(
      "Größe & Preis 你好\n\nTotal\n\n42\n\n",
    );
  });

  it("reads the document2.xml that some versions of Word write", async () => {
    const file = makeZip({
      "_rels/.rels": {
        data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/word/document2.xml"/></Relationships>`,
      },
      "word/document2.xml": { data: documentXml(paragraph("Hello")) },
    });
    expect(await read(file, "docx")).toBe("Hello\n\n");
  });

  it.each([
    ["honest about its size", undefined],
    ["lying about its size", 100],
  ])("stops unpacking a zip bomb that is %s", async (_name, claimedSize) => {
    // 200 MB of spaces, about 200 KB as a zip
    const bomb = Buffer.alloc(200 * 1024 * 1024, " ");
    const file = makeDocx([], {
      "word/document.xml": { data: bomb, claimedSize },
    });
    expect(file.length).toBeLessThan(1024 * 1024);

    const before = process.memoryUsage().rss;
    let peak = before;
    const watch = setInterval(() => {
      peak = Math.max(peak, process.memoryUsage().rss);
    }, 5);
    const message = await failure(file, "docx");
    clearInterval(watch);

    expect(message).toContain("too much content");
    expect(peak - before).toBeLessThan(150 * 1024 * 1024);
  }, 60_000);

  it("survives a file that needs too much memory to parse", async () => {
    const file = makeDocx([], {
      "word/document.xml": { data: documentXml("<w:p/>".repeat(3e6)) },
    });
    expect(await failure(file, "docx")).toContain("too much content");
  }, 60_000);

  it("counts all parts together", async () => {
    const styles = `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${" ".repeat(11 * 1024 * 1024)}</w:styles>`;
    const file = makeDocx([], {
      "word/styles.xml": { data: styles },
      "word/document.xml": { data: documentXml(" ".repeat(11 * 1024 * 1024)) },
    });
    expect(await failure(file, "docx")).toContain("too much content");
  });

  it("does not unpack images, however large", async () => {
    const file = makeDocx(["Text"], {
      "word/media/image1.bmp": { data: Buffer.alloc(60 * 1024 * 1024) },
    });
    expect(await read(file, "docx")).toBe("Text\n\n");
  });

  it("loads nothing from outside the file", async () => {
    const onRequest = vi.fn((_req, res) => res.end("x"));
    const server = createServer(onRequest).listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.png`;
    try {
      const file = makeDocx([], {
        "word/_rels/document.xml.rels": {
          data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${url}" TargetMode="External"/></Relationships>`,
        },
        "word/document.xml": {
          data: `<!DOCTYPE x [<!ENTITY e SYSTEM "${url}">]>${documentXml(
            `<w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><a:blip r:link="rId9"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>${paragraph("After")}`,
          ).replace(/^<\?xml.*?\?>\s*/, "")}`,
        },
      });
      expect(await read(file, "docx")).toContain("After");
      expect(onRequest).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });

  it.each([
    ["an image", PNG, "not a valid Word document"],
    ["plain text", Buffer.from("hello"), "not a valid Word document"],
    [
      "another kind of zip",
      makeZip({ "xl/workbook.xml": { data: "<workbook/>" } }),
      "not a valid Word document",
    ],
    [
      "an old or password protected Word file",
      Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), PNG]),
      "password protected or in the old .doc format",
    ],
    [
      "cut off in the middle",
      makeDocx(["Hello"]).subarray(0, 300),
      "not a valid Word document",
    ],
    [
      "damaged inside",
      makeDocx([], { "word/document.xml": { data: "<w:document>" } }),
      "could not be read",
    ],
    [
      "pointing outside itself",
      (() => {
        const file = makeDocx(["Hello"]);
        file.writeUInt32LE(0xfffffff0, file.length - 6);
        return file;
      })(),
      "could not be read",
    ],
  ])("refuses %s", async (_name, file, reason) => {
    expect(await failure(file, "docx")).toContain(reason);
  });
});

describe("text files", () => {
  const TEXT = "Größe\r\n\r\n你好\rend";
  const EXPECTED = "Größe\n\n你好\nend";
  const utf16le = Buffer.from(`\uFEFF${TEXT}`, "utf16le");

  it.each([
    ["UTF-8", Buffer.from(TEXT)],
    ["UTF-8 with a byte order mark", Buffer.from(`\uFEFF${TEXT}`)],
    ["UTF-16 little endian", utf16le],
    ["UTF-16 big endian", Buffer.from(utf16le).swap16()],
  ])("reads %s", async (_name, file) => {
    expect(await read(file, "txt")).toBe(EXPECTED);
  });

  it.each([
    ["an image", PNG],
    ["a Word file", makeDocx(["Hello"])],
    ["a PDF", Buffer.from("%PDF-1.4\n1 0 obj\n")],
    ["text with zero bytes", Buffer.from("abc\0def")],
    ["UTF-16 cut in half", utf16le.subarray(0, 5)],
    ["text in an old encoding", Buffer.from("Gr\u00f6\u00dfe", "latin1")],
  ])("refuses %s", async (_name, file) => {
    expect(await failure(file, "txt")).toContain("not plain text");
  });

  it("gives an empty text for an empty file", async () => {
    expect(await read(Buffer.alloc(0), "txt")).toBe("");
  });
});

it("refuses a type nobody can upload", async () => {
  await expect(extractText(PNG, "image/png")).rejects.toThrow("not supported");
});
