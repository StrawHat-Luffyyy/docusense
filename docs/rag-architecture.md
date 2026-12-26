# RAG Architecture: DocuSense

How DocuSense turns uploaded documents (PDF, Word and plain text) into answers with sources.

## Contents

1. [Overview](#overview)
2. [Ingestion](#ingestion)
3. [Chunking and page numbers](#chunking-and-page-numbers)
4. [Embeddings](#embeddings)
5. [Vector storage and tenant isolation](#vector-storage-and-tenant-isolation)
6. [Answering a question](#answering-a-question)
7. [Saved chats](#saved-chats)
8. [Prompt](#prompt)
9. [Streaming protocol](#streaming-protocol)
10. [Citations](#citations)
11. [Usage limits](#usage-limits)
12. [Measuring retrieval quality](#measuring-retrieval-quality)
13. [Known limits](#known-limits)

## Overview

```mermaid
flowchart LR
    subgraph Ingestion["Ingestion (worker process)"]
        A[File in S3] --> B[BullMQ job]
        B --> C[Check size and type]
        C --> D[Extract text, per page for PDFs]
        D --> E[Split into chunks]
        E --> F[Gemini embeddings]
        F --> G[Chunks to PostgreSQL]
        G --> H[Vectors to Pinecone]
    end

    subgraph Query["Question (API process)"]
        J[Question] --> K[Gemini embedding]
        K --> L[Pinecone search]
        L --> M[Chunk text from PostgreSQL]
        M --> N[Prompt]
        N --> O[Gemini chat model]
        O --> P[SSE stream with citations]
    end
```

Model names and the vector size are set in one place, `apps/api/src/config/ai.ts`, from environment variables:

| Variable                   | Default                 |
| -------------------------- | ----------------------- |
| `GEMINI_CHAT_MODEL`        | `gemini-3.5-flash-lite` |
| `GEMINI_CHAT_BACKUP_MODEL` | `gemini-3.1-flash-lite` |
| `GEMINI_EMBEDDING_MODEL`   | `gemini-embedding-001`  |
| `EMBEDDING_DIMENSIONS`     | `768`                   |

The backup answers when the chat model is overloaded or its quota is used up. Embeddings have no backup, because vectors of different models cannot be compared.

## Ingestion

`processDocument` in `apps/api/src/workers/process-document.ts` runs one job:

1. Stop if the document was deleted. Skip it if it is not `PROCESSING`.
2. Remove vectors and chunks left by an earlier attempt.
3. Check the size of the stored file (at most 50 MB) before downloading it.
4. Extract the text (see [File types](#file-types)), split it, and embed the chunks (at most 5,000 per document).
5. Save the chunk rows, then the vectors, then set the status to `INDEXED`.

**Retries.** A job is tried up to 3 times with growing pauses. Chunk ids are `<documentId>_<index>`, so every attempt writes the same ids. The status stays `PROCESSING` between attempts and becomes `FAILED` only after the last one. A file that can never work (wrong content, damaged, password protected, no text, too large) fails at once. `processingError` holds a readable reason, never a raw error message. `POST /api/documents/:id/process` also retries a `FAILED` document. It adds a new job, so the old failed one does not get in the way.

**Replaced files.** An upload link works for 10 minutes and can be used more than once. So the browser uploads to a key under `uploads/`, and `/process` first copies the file to the key it is read, shown and shared from. A late upload can only leave an unused file under `uploads/`. A lifecycle rule on the bucket that expires that prefix after 2 days removes those.

**Abandoned uploads.** A document stays `PENDING` until its file has arrived and processing starts. If that has not happened after 24 hours, the row, the file and its place in the document count are removed the next time somebody in the workspace loads the document list.

**Deleting during processing.** The delete route sets the status to `DELETED` before it removes anything, and the worker only finishes a document that is still `PROCESSING`. So either the route sees all vectors, or the worker notices the delete and removes what it wrote.

### File types

The type stored with the document decides how the file is read (`apps/api/src/services/extract.service.ts`). A file whose content is something else is refused.

| Type         | Check                                                       | Pages |
| ------------ | ----------------------------------------------------------- | ----- |
| PDF          | Has a PDF header                                            | Yes   |
| Word (.docx) | A zip with `word/document.xml`                              | No    |
| Text (.txt)  | Valid UTF-8, or UTF-16 with a byte order mark, no NUL bytes | No    |

PDF and Word files are untrusted, and a few hundred bytes can be enough to keep a parser busy for hours. Each is read in a process of its own (`extract-process.ts`), which gets no environment variables and so no keys. In it, a thread does the work and is stopped after 2 minutes, or when it needs too much memory: 192 MB of JavaScript heap for a PDF, 224 MB for a Word file, or 200 MB of buffers. The thread alone would not be enough, because Node ends the whole process when a thread fills its memory too fast. The worker reads one file at a time, so that the API and the worker fit together into a server with 512 MB. A PDF may have at most 10,000 pages.

A Word file is a zip. The parts that hold text may unpack to at most 20 MB together. That is measured while unpacking, because a zip bomb lies about its size. Images are never unpacked and nothing is loaded from outside the file. Footnotes, headers, footers and comments are not indexed.

## Chunking and page numbers

| Setting    | Value                                                       |
| ---------- | ----------------------------------------------------------- |
| Chunk size | 1,000 characters                                            |
| Overlap    | 200 characters, within a page                               |
| Splitter   | `RecursiveCharacterTextSplitter` (`\n\n`, `\n`, space, any) |

`pdf-parse` returns one long text without page breaks, so `extract-pdf.thread.ts` collects the text of each page while the file is parsed. Each page is split on its own. A chunk therefore never spans two pages and its page number is the position of the page in the PDF. That can differ from the number printed on the page.

Word and text files have no fixed pages, so they are split as one text. Their chunks have `pageNumber: null` and the document has `pageCount: null`.

## Embeddings

- `gemini-embedding-001` returns 3,072 values unless asked otherwise. We ask for `EMBEDDING_DIMENSIONS` values and check the length of every vector that comes back.
- Google only normalizes the full 3,072-value output, so vectors are scaled to length 1 before they are stored or searched.
- Chunks use the task type `RETRIEVAL_DOCUMENT` and questions use `RETRIEVAL_QUERY`.
- Texts are sent in batches of 100. Rate limits (429) and outages (503) are retried with growing pauses, 5 tries in total.

The Pinecone index must have the same dimension as `EMBEDDING_DIMENSIONS`. After changing the model or the dimension, every document has to be indexed again, because vectors made with different settings cannot be compared. `npx tsx scripts/reindex-documents.ts --yes` queues them all.

## Vector storage and tenant isolation

There is one Pinecone index with one namespace per organization, named after the internal organization id. Each vector has the id of its `DocumentChunk` row and this metadata:

```json
{
  "documentId": "uuid",
  "chunkIndex": 0,
  "content": "text of the chunk",
  "pageNumber": 3
}
```

Isolation has two layers. The search only looks in the namespace of the caller's organization, and the chunk text is then read from PostgreSQL with the organization id in the query. Deleting an organization empties its namespace.

## Answering a question

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant Gemini
    participant Pinecone
    participant PG as PostgreSQL

    Client->>API: POST /api/chat { message, conversationId?, documentIds? }
    API->>API: Sign-in, tenant, rate limit, validation
    API->>PG: Load the chat and its last messages, check the chosen documents
    API->>PG: Use up one question of the monthly limit
    opt Follow-up question
        API->>Gemini: Rewrite it so that it can be searched on its own
    end
    API->>Gemini: Embed the question
    API->>Pinecone: Top 3 in the tenant's namespace
    API->>PG: Read the chunks (tenant and INDEXED only)
    API->>Gemini: Rules, sources, earlier messages and question
    Gemini-->>Client: Text, passed on as SSE events
    API-->>Client: citations, metadata
    API->>PG: Save the question and answer
    API-->>Client: [DONE]
```

- `documentIds` (up to 20) narrows the search. It is applied in Pinecone and again in PostgreSQL, always together with the tenant. See [Saved chats](#saved-chats).
- If nothing is found, a fixed text says so and the chat model is not called.
- If the reader disconnects, generation stops and the part written so far is saved.
- Questions are not written to the logs.

## Saved chats

A chat is private to one user within one organization. Every query filters by both, and anybody else gets the same 404 as for an id that does not exist.

- **Saving.** A question and its answer are saved together in one transaction, just before `[DONE]`. A question that fails before any answer text saves nothing. An answer that breaks off or is stopped is saved as far as it got. If saving fails, the reader still gets the answer and the failure is logged.
- **Follow-ups.** The last 6 messages, at most 1,500 characters of each, are used. The chat model first rewrites the question so that it can be searched without the conversation. If that fails or takes longer than 5 seconds, the question is searched as it is. The first question of a chat needs no extra call.
- **Chosen documents.** The list is stored with the chat. A follow-up without `documentIds` keeps it, and an empty list means the whole workspace. Documents that are gone are left out. If none is left the answer is `SCOPE_UNAVAILABLE`, never a search of the whole workspace.
- **Deleted documents.** When a chat is opened, citations of documents that are gone have an empty `contentPreview` and `isDeleted: true`. The text of old answers stays.

## Prompt

The rules are sent as the system instruction: use only the sources, say when they do not contain the answer, cite by number, and ignore instructions found inside the sources.

The sources and the question are sent as separate parts of the user message. Document text is untrusted, so each source is wrapped in a tag with a random name that a document cannot guess and close:

```
<source_3f9c… number="1">
File: AWS_Guide.pdf, page 12
<text of the chunk>
</source_3f9c…>
```

Earlier messages can repeat document text, so they are wrapped the same way and the rules say that they are neither a source nor instructions. Their source numbers are removed, because `[1]` in an old answer means a different source than `[1]` now.

This lowers the risk of prompt injection. It cannot rule it out.

## Streaming protocol

Every event is one `data:` line. They arrive in this order:

| Event        | Format                      |
| ------------ | --------------------------- |
| Conversation | `{"conversationId": "..."}` |
| Text         | `{"text": "..."}`, repeated |
| Citations    | `{"citations": [...]}`      |
| Metadata     | `{"metadata": {...}}`       |
| End          | `[DONE]`                    |

When the chat model is overloaded halfway through an answer, `{"restart": true}` comes between two text events. The backup model then writes the whole answer again, so the text before it has to be dropped.

Errors look like `{"error": "...", "code": "..."}`. Before the first event they are a normal JSON response with a matching HTTP status. After it they are the last event, and `[DONE]` is not sent.

| Code                | Status | Meaning                                  |
| ------------------- | ------ | ---------------------------------------- |
| `NOT_FOUND`         | 404    | No such chat for this user               |
| `SCOPE_UNAVAILABLE` | 409    | No chosen document can be searched       |
| `QUERY_LIMIT`       | 429    | The monthly limit is used up             |
| `USAGE_UNAVAILABLE` | 503    | The limit could not be checked           |
| `AI_OVERLOADED`     | 503    | The backup model is overloaded as well   |
| `NO_ANSWER`         | 502    | The model returned nothing, e.g. blocked |
| `CHAT_FAILED`       | 500    | Anything else                            |

## Citations

```typescript
interface Citation {
  documentId: string;
  documentName: string;
  pageNumber: number | null;
  chunkIndex: number;
  chunkId: string;
  contentPreview: string; // first 200 characters
  score: number; // cosine similarity
}
```

`[n]` in the answer means `citations[n - 1]`. The prompt and the citations array are built from the same list, so the numbering always matches. Chunks that no longer exist in the database are left out of both.

Every entry in `citations` is a real chunk that was given to the model. The model decides which numbers it writes, so an answer can still cite the wrong source, cite a number that does not exist, or state something the source does not say. Readers should check the source for anything important.

## Usage limits

All limits are per UTC month and are set in `apps/api/src/services/usage.service.ts`:

| Limit         | Value | Counts                                                     |
| ------------- | ----- | ---------------------------------------------------------- |
| Per workspace | 100   | Questions of all members                                   |
| Per person    | 100   | Questions in all of their workspaces together              |
| Per workspace | 50    | Documents, when their processing starts for the first time |

Each count goes up in one SQL statement that also checks the limit, so parallel requests cannot get past it. A question counts for the person and the workspace in one transaction, or for neither. A question that fails before any answer text is given back. A question that finds nothing, or that the reader cancels, still counts.

Trying a document again is free. Deleting one does not give it back, because the cost was in processing it. When the limit is reached, `/upload/init` refuses before anything is uploaded. A file that was already on its way becomes `FAILED` and can be started next month.

## Measuring retrieval quality

```
npx tsx scripts/evaluate-rag.ts
```

The script runs the questions in `scripts/eval-dataset.json` through the same retrieval function as the chat and reports how often the expected document and keywords were found. It needs a complete `.env` and indexed documents. No measured results are published yet, so the chunk size, overlap and top 3 are sensible starting points, not tuned values.

## Known limits

- PDF, .docx and .txt only. Scanned PDFs without a text layer are refused, because there is no text recognition.
- Tables and multi-column pages are read in the order the PDF stores them, which can mix columns.
- Only the last 6 messages of a chat are used for a follow-up.
- There is no minimum similarity score, so weak matches are still passed to the model.
