/** What the API accepts. It has the same list in extract.types.ts. */
const FILE_TYPES = [
  { mimeType: "application/pdf", extension: ".pdf", label: "PDF" },
  {
    mimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: ".docx",
    label: "Word",
  },
  { mimeType: "text/plain", extension: ".txt", label: "Text" },
];

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** The `accept` option of react-dropzone. */
export const ACCEPTED_FILES = Object.fromEntries(
  FILE_TYPES.map(({ mimeType, extension }) => [mimeType, [extension]]),
);

/** Short name of a type, or undefined for one we do not know. */
export function fileTypeLabel(mimeType: string | null): string | undefined {
  return FILE_TYPES.find((type) => type.mimeType === mimeType)?.label;
}

/**
 * The type to declare for a file. The extension goes first, because browsers
 * report no type for a .docx on computers without Word.
 */
export function getMimeType(file: File): string {
  const name = file.name.toLowerCase();
  const match = FILE_TYPES.find(({ extension }) => name.endsWith(extension));
  return match?.mimeType ?? file.type;
}
