/** Every kind of file that can be uploaded. The web app has the same list. */
export const FILE_TYPES = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
} as const;

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export const FILE_MISSING_MESSAGE =
  "The file never arrived in storage. Please upload it again.";

/**
 * Browsers upload to a key under this prefix. The upload link keeps working for
 * 10 minutes, so the file is copied out of its reach before it is read.
 * Whatever is still here after that can be expired by a rule on the bucket.
 */
export const UPLOAD_PREFIX = "uploads/";
