import type { MarkRect } from "@/components/ui/PageSheet";
import recorded from "./demo.json";

/**
 * The demo document is DocuSense's own RAG guide. demo.json holds questions
 * asked about it in the live product, with the answers as they came back.
 * Never edit an answer: record a new question instead.
 */
export const DEMO_FILE = "rag-architecture.pdf";

/** The demo document, opened at a page. */
export const demoFileUrl = (page: number) => `/demo/${DEMO_FILE}#page=${page}`;

export interface DemoAnswer {
  question: string;
  answer: string;
  citations: { pageNumber: number; chunkIndex: number; score: number }[];
  metadata: { retrievalTimeMs: number; generationTimeMs: number };
  /** The page to show, and the words on it that the answer came from */
  page: number;
  marks: readonly MarkRect[];
}

const [chunkSize, uploadLink, cost] = recorded;

export const CHUNK_SIZE: DemoAnswer = {
  ...chunkSize,
  page: 5,
  marks: [
    [9.8, 15.28, 30.67, 2.19],
    [9.8, 18.56, 42.53, 2.19],
  ],
};

export const UPLOAD_LINK: DemoAnswer = {
  ...uploadLink,
  page: 3,
  marks: [[26.31, 56, 37.42, 2.19]],
};

/** Not in the document, and the answer says so */
export const COST: DemoAnswer = { ...cost, page: 1, marks: [] };

/**
 * Where the passages of the demo document sit: page, top and height in percent
 * of the page. The place in the list is the chunkIndex.
 */
export const PASSAGES: readonly (readonly [number, number, number])[] = [
  [1, 7.5, 57],
  [2, 6.5, 72.8],
  [3, 6.5, 48.6],
  [3, 47.3, 37.7],
  [3, 76.1, 13.6],
  [4, 6.2, 50.5],
  [4, 51.3, 16],
  [5, 6.5, 64.5],
  [5, 62.6, 26.6],
  [6, 6.5, 78.5],
  [6, 62.5, 19.5],
  [7, 6.1, 18],
  [8, 6.5, 41.6],
  [8, 42.6, 15.3],
  [9, 6.5, 48.1],
  [10, 6.5, 65.4],
  [11, 6.5, 45.7],
  [12, 6.5, 61],
  [12, 50.7, 31.8],
  [13, 6.5, 24.1],
];
