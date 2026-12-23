import { extname } from "path";
import { Worker } from "worker_threads";
import { UnrecoverableError } from "bullmq";
import { logger } from "../utils/logger.js";
import type { DocxFailure, DocxResult } from "./extract-docx.thread.js";
import { FILE_TYPES } from "./extract.types.js";
import { extractPdfPages } from "./pdf.service.js";

/**
 * A problem with the file itself. It is not retried, and its message is shown
 * to the user.
 */
export class DocumentError extends UnrecoverableError {}

export interface ExtractedText {
  /** One text per page, or a single one for files without pages. */
  pages: string[];
  hasPageNumbers: boolean;
}

/**
 * Word files are zips of XML. Reading 10 MB of XML (roughly 800 full pages)
 * takes about 500 MB of memory, so larger ones are refused.
 */
const DOCX_LIMITS = {
  unpackedBytes: 20 * 1024 * 1024,
  memoryMb: 512,
  timeoutMs: 120_000,
};

const DOCX_FAILURES: Record<DocxFailure, string> = {
  NOT_DOCX: "This file is not a valid Word document (.docx).",
  TOO_LARGE:
    "This Word document has too much content to read. Split it into smaller files and upload them separately.",
  UNREADABLE: "This Word document could not be read. The file may be damaged.",
};

/** Old .doc files and password protected .docx files both start like this */
const OLE_HEADER = Buffer.from("d0cf11e0a1b11ae1", "hex");

/** PDF readers accept the header anywhere in the first 1024 bytes */
const looksLikePdf = (file: Buffer) => file.subarray(0, 1024).includes("%PDF-");

async function readPdf(file: Buffer): Promise<string[]> {
  if (!looksLikePdf(file)) {
    throw new DocumentError("This file is not a valid PDF.");
  }
  try {
    return await extractPdfPages(file);
  } catch (error) {
    logger.warn({ err: error }, "PDF could not be parsed");
    throw new DocumentError(
      (error as Error)?.name === "PasswordException"
        ? "This PDF is password protected. Remove the password and upload it again."
        : "This PDF could not be read. The file may be damaged.",
    );
  }
}

/** Reads the file in a thread that can be stopped when it needs too much. */
function runDocxThread(file: Buffer): Promise<DocxResult> {
  return new Promise((resolve) => {
    // A .ts file in development and tests, a .js file once built
    const name = `./extract-docx.thread${extname(import.meta.url)}`;
    const thread = new Worker(new URL(name, import.meta.url), {
      workerData: { file, maxBytes: DOCX_LIMITS.unpackedBytes },
      resourceLimits: { maxOldGenerationSizeMb: DOCX_LIMITS.memoryMb },
    });
    const timer = setTimeout(() => {
      resolve({ failure: "TOO_LARGE", detail: "timeout" });
      void thread.terminate();
    }, DOCX_LIMITS.timeoutMs);

    thread.on("message", resolve);
    thread.on("error", (error: NodeJS.ErrnoException) => {
      const isTooLarge = error.code === "ERR_WORKER_OUT_OF_MEMORY";
      resolve({
        failure: isTooLarge ? "TOO_LARGE" : "UNREADABLE",
        detail: String(error),
      });
    });
    thread.on("exit", () => {
      clearTimeout(timer);
      resolve({ failure: "UNREADABLE", detail: "thread ended early" });
    });
  });
}

async function readDocx(file: Buffer): Promise<string> {
  if (file.subarray(0, OLE_HEADER.length).equals(OLE_HEADER)) {
    throw new DocumentError(
      "This Word document is password protected or in the old .doc format. Save it as a .docx file without a password and upload it again.",
    );
  }
  const result = await runDocxThread(file);
  if ("failure" in result) {
    logger.warn(result, "Word document could not be read");
    throw new DocumentError(DOCX_FAILURES[result.failure]);
  }
  return result.text;
}

function readTxt(file: Buffer): string {
  const [first, second] = file;
  const encoding =
    first === 0xff && second === 0xfe
      ? "utf-16le"
      : first === 0xfe && second === 0xff
        ? "utf-16be"
        : "utf-8";
  try {
    // Also removes the byte order mark
    const text = new TextDecoder(encoding, { fatal: true }).decode(file);
    if (!text.includes("\0") && !looksLikePdf(file)) return text;
  } catch {
    // Not valid in this encoding
  }
  throw new DocumentError(
    "This file is not plain text. If it is, save it with UTF-8 encoding and upload it again.",
  );
}

/** Text of a file without pages, in the form the chunking expects. */
const singleText = (text: string): ExtractedText => ({
  pages: [
    text
      .replace(/\r\n?/g, "\n")
      // PostgreSQL cannot store NUL characters
      .replaceAll("\0", ""),
  ],
  hasPageNumbers: false,
});

/**
 * Reads the text of a file. `mimeType` decides how, and a file whose content
 * is something else is refused with a DocumentError.
 */
export async function extractText(
  file: Buffer,
  mimeType: string,
): Promise<ExtractedText> {
  switch (mimeType) {
    case FILE_TYPES.pdf:
      return { pages: await readPdf(file), hasPageNumbers: true };
    case FILE_TYPES.docx:
      return singleText(await readDocx(file));
    case FILE_TYPES.txt:
      return singleText(readTxt(file));
    default:
      throw new DocumentError("This file type is not supported.");
  }
}
