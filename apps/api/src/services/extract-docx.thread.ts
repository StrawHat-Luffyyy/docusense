/**
 * Reads the text of one Word file. Runs in its own thread, started by
 * extract.service.ts, because parsing a large file takes seconds of pure CPU.
 *
 * Node runs this file as it is during development and tests, so it may only
 * import packages.
 */
import { parentPort, workerData } from "node:worker_threads";
import { inflateRawSync } from "node:zlib";
import mammoth from "mammoth";

export type DocxFailure = "NOT_DOCX" | "TOO_LARGE" | "UNREADABLE";
export type DocxResult =
  { text: string } | { failure: DocxFailure; detail?: string };

class DocxError extends Error {
  readonly failure: DocxFailure;
  constructor(failure: DocxFailure) {
    super(failure);
    this.failure = failure;
  }
}

const END_OF_DIRECTORY = Buffer.from("PK\x05\x06", "latin1");
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;

/**
 * Opens a zip without unpacking anything. A part is unpacked when it is read,
 * and all parts together may not grow past `maxBytes`. The sizes written in the
 * zip are not trusted for this, because a zip bomb lies about them.
 */
function openZip(zip: Buffer, maxBytes: number) {
  const end = zip.lastIndexOf(END_OF_DIRECTORY);
  if (end < 0) throw new DocxError("NOT_DOCX");

  /** Name of a part and where its directory entry starts */
  const parts = new Map<string, number>();
  let position = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(position) !== DIRECTORY_ENTRY) {
      throw new DocxError("UNREADABLE");
    }
    const nameEnd = position + 46 + zip.readUInt16LE(position + 28);
    parts.set(zip.toString("utf8", position + 46, nameEnd), position);
    position =
      nameEnd +
      zip.readUInt16LE(position + 30) +
      zip.readUInt16LE(position + 32);
  }

  let bytesLeft = maxBytes;
  const unpack = (name: string): Buffer => {
    const entry = parts.get(name)!;
    const header = zip.readUInt32LE(entry + 42);
    if (zip.readUInt32LE(header) !== LOCAL_HEADER) {
      throw new DocxError("UNREADABLE");
    }
    const start =
      header +
      30 +
      zip.readUInt16LE(header + 26) +
      zip.readUInt16LE(header + 28);
    const packed = zip.subarray(start, start + zip.readUInt32LE(entry + 20));

    const method = zip.readUInt16LE(entry + 10);
    if (method !== 0 && method !== 8) throw new DocxError("UNREADABLE");
    let part = packed;
    if (method === 8) {
      try {
        part = inflateRawSync(packed, { maxOutputLength: bytesLeft + 1 });
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        throw code === "ERR_BUFFER_TOO_LARGE"
          ? new DocxError("TOO_LARGE")
          : error;
      }
    }
    bytesLeft -= part.length;
    if (bytesLeft < 0) throw new DocxError("TOO_LARGE");
    return part;
  };

  return {
    names: [...parts.keys()],
    exists: (name: string) => parts.has(name),
    read: async (name: string, encoding?: BufferEncoding) =>
      encoding ? unpack(name).toString(encoding) : unpack(name),
  };
}

async function readDocx(file: Buffer, maxBytes: number): Promise<string> {
  const zip = openZip(file, maxBytes);
  // Some versions of Word call it document2.xml
  if (!zip.names.some((name) => /^word\/document\d*\.xml$/.test(name))) {
    throw new DocxError("NOT_DOCX");
  }
  // Given an opened zip, mammoth does not unpack the file itself. It never
  // loads anything from outside the file: that is off unless asked for.
  const input = { file: zip } as unknown as Parameters<
    typeof mammoth.extractRawText
  >[0];
  return (await mammoth.extractRawText(input)).value;
}

const { file, maxBytes } = workerData as { file: Uint8Array; maxBytes: number };
let result: DocxResult;
try {
  const buffer = Buffer.from(file.buffer, file.byteOffset, file.length);
  result = { text: await readDocx(buffer, maxBytes) };
} catch (error) {
  result =
    error instanceof DocxError
      ? { failure: error.failure }
      : { failure: "UNREADABLE", detail: String(error).slice(0, 500) };
}
parentPort!.postMessage(result);
