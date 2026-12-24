export const DOCX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const LABELS: Record<string, string> = {
  "application/pdf": "PDF document",
  "text/plain": "Text file",
  [DOCX_MIME_TYPE]: "Word document",
};

export function fileTypeLabel(mimeType: string): string {
  return LABELS[mimeType] ?? "Other file";
}
