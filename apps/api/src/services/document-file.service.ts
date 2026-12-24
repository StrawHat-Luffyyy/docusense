import { AppError } from "../middleware/errorHandler.js";
import type { Document } from "../generated/prisma/client.js";
import { s3Service } from "./s3.service.js";

const URL_LIFETIME_SEC = 5 * 60;

/**
 * How each supported type is served. Anything else is a plain download, so a
 * file can never reach the browser as a web page or a script.
 */
const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const SERVED_TYPES = new Map([
  [
    "application/pdf",
    { contentType: "application/pdf", extension: ".pdf", canShow: true },
  ],
  [
    "text/plain",
    {
      contentType: "text/plain; charset=utf-8",
      extension: ".txt",
      canShow: true,
    },
  ],
  [DOCX_TYPE, { contentType: DOCX_TYPE, extension: ".docx", canShow: false }],
]);
const UNKNOWN_TYPE = {
  contentType: "application/octet-stream",
  extension: ".bin",
  canShow: false,
};

/**
 * The name people see: as they wrote it, on one line. Left out are path
 * separators and invisible characters, which can turn text around to disguise
 * an extension or carry text that only the AI reads. Two of those stay: Hindi,
 * Persian and emoji need the (non-)joiner.
 */
export function displayName(filename: string): string {
  return (
    filename
      .normalize("NFC")
      .slice(0, 255)
      .replace(/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}/\\]|(?![\u200C\u200D])\p{Cf}/gu, "_")
      // Nothing that anyone could see or click
      .replace(/^[\s.\p{Default_Ignorable_Code_Point}]*$/u, "_")
  );
}

/** Header value with the real name for browsers and an ASCII one for the rest. */
export function contentDisposition(
  type: "inline" | "attachment",
  filename: string,
): string {
  // Control characters break the header. Bidi ones disguise the extension.
  const name = filename.replace(/[\p{Cc}\p{Cs}\p{Bidi_Control}]/gu, "_");
  const ascii = name.replace(/[^\x20-\x7e]|["\\%]/gu, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/** False before the upload is confirmed and once the document is deleted. */
export function hasFile(document: Pick<Document, "status">): boolean {
  return document.status !== "PENDING" && document.status !== "DELETED";
}

/**
 * A short-lived address of the stored file. Check first that the caller may
 * read the document. The URL is a secret: anyone who has it can open the file.
 */
export async function getFileAccess(
  document: Pick<Document, "filename" | "mimeType" | "storageKey">,
  { download }: { download: boolean },
) {
  // Processing removes a file that was not what the uploader declared
  if ((await s3Service.getObjectSize(document.storageKey)) === null) {
    throw new AppError(
      404,
      "The file is missing from storage. Please upload it again.",
      "FILE_MISSING",
    );
  }

  const { contentType, extension, canShow } =
    SERVED_TYPES.get(document.mimeType) ?? UNKNOWN_TYPE;
  const { filename, mimeType } = document;
  // The extension decides what a saved file opens with
  const savedName = filename.toLowerCase().endsWith(extension)
    ? filename
    : filename + extension;

  const expiresAt = new Date(Date.now() + URL_LIFETIME_SEC * 1000);
  const url = await s3Service.createPresignedGetUrl(document.storageKey, {
    contentType,
    contentDisposition: contentDisposition(
      canShow && !download ? "inline" : "attachment",
      savedName,
    ),
    expiresInSec: URL_LIFETIME_SEC,
  });
  return { url, filename, mimeType, expiresAt: expiresAt.toISOString() };
}
