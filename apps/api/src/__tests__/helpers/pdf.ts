import { deflateSync } from "zlib";

const FONT = "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>";

/** A PDF out of its numbered objects. Number 1 has to be the catalog. */
function makePdf(objects: (string | Buffer)[]): Buffer {
  const parts = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((object, i) => {
    const part = Buffer.concat([
      Buffer.from(`${i + 1} 0 obj\n`),
      Buffer.from(object as string),
      Buffer.from("\nendobj\n"),
    ]);
    offsets.push(size);
    parts.push(part);
    size += part.length;
  });
  const table = offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${size}\n%%EOF`,
    ),
  );
  return Buffer.concat(parts);
}

const stream = (data: string | Buffer, dict = "") =>
  Buffer.concat([
    Buffer.from(`<<${dict}/Length ${data.length}>>stream\n`),
    Buffer.from(data as string),
    Buffer.from("\nendstream"),
  ]);

/** A one page PDF that can lie about its page count. */
export const onePagePdf = (
  content: string | Buffer,
  { pageCount = 1, moreObjects = [] as Buffer[] } = {},
) =>
  makePdf([
    "<</Type/Catalog/Pages 2 0 R>>",
    `<</Type/Pages/Count ${pageCount}/Kids[3 0 R]>>`,
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>/XObject<</X 6 0 R>>>>>>`,
    stream(deflateSync(content, { level: 9 }), "/Filter/FlateDecode"),
    FONT,
    ...moreObjects,
  ]);

/** Forms that each draw the next one ten times: 10 ** levels texts. */
export const nestedFormsPdf = (levels: number) =>
  onePagePdf("/X Do", {
    moreObjects: Array.from({ length: levels }, (_, i) =>
      stream(
        i === levels - 1 ? "BT /F 1 Tf (a) Tj ET" : "/X Do ".repeat(10),
        `/Type/XObject/Subtype/Form/BBox[0 0 9 9]/Resources<</XObject<</X ${7 + i} 0 R>>/Font<</F 5 0 R>>>>`,
      ),
    ),
  });
