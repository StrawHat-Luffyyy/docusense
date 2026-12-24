<div align="center">

# 📄 DocuSense

**AI-Powered Document Intelligence Platform**

Upload documents. Ask questions. Get answers with source citations.

[![CI Pipeline](https://github.com/StrawHat-Luffyyy/docusense/actions/workflows/ci.yml/badge.svg)](https://github.com/StrawHat-Luffyyy/docusense/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-blue?logo=typescript)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

[Live Demo](https://docusense-web-ten.vercel.app) · [Architecture](#architecture) · [Local Setup](#local-development)

</div>

---

## 🎯 Problem Statement

Organizations deal with growing volumes of documents — policies, guides, reports, contracts. Finding specific information across these documents is time-consuming and error-prone.

**DocuSense** solves this by building a **Retrieval-Augmented Generation (RAG)** pipeline that lets users upload PDF, Word (.docx) and text files and ask natural language questions, receiving AI-generated answers grounded in their actual documents — with source citations that trace every answer back to its document and, for PDFs, the exact page.

---

## 🎥 Demo

An answer with its sources, and the cited page of the document open beside it:

![An answer in DocuSense next to the cited page of the PDF](apps/web/public/product-light.webp)

---

## 🏗️ Architecture

```mermaid
flowchart TB
    subgraph Client["Frontend — Vercel"]
        Browser["Next.js 15<br/>React 19 + Tailwind"]
    end

    subgraph Auth["Authentication"]
        Clerk["Clerk<br/>Multi-tenant Orgs"]
    end

    subgraph Backend["Backend — Render"]
        API["Express.js API<br/>Node.js"]
        Worker["BullMQ Worker<br/>Async Ingestion"]
    end

    subgraph Storage["Data Layer"]
        PG["PostgreSQL<br/>Document Metadata + Chunks"]
        Redis["Redis / Valkey<br/>Queue + Rate Limiting"]
        S3["AWS S3<br/>Uploaded files"]
        PC["Pinecone<br/>Vector Embeddings"]
    end

    subgraph AI["AI Services"]
        GeminiEmbed["Gemini Embedding<br/>gemini-embedding-001"]
        GeminiChat["Gemini Chat<br/>gemini-3.5-flash-lite"]
    end

    Browser -->|Clerk JWT| API
    Browser -->|Presigned PUT| S3
    API --> PG
    API --> Redis
    API --> PC
    API --> GeminiEmbed
    API --> GeminiChat
    API -.->|"Enqueue"| Redis
    Redis -.->|"Dequeue"| Worker
    Worker --> S3
    Worker --> PG
    Worker --> PC
    Worker --> GeminiEmbed
    Clerk -->|Webhooks| API
```

---

## 🔧 System Design Decisions

| Decision        | Choice             | Rationale                                                                    |
| --------------- | ------------------ | ---------------------------------------------------------------------------- |
| **Framework**   | Express.js 5       | Mature ecosystem, middleware composability, team familiarity                 |
| **ORM**         | Prisma 7           | Type-safe queries, automatic migrations, PostgreSQL adapter                  |
| **Queue**       | BullMQ + Redis     | Reliable job processing with retries and backoff                             |
| **Vector DB**   | Pinecone           | Managed service, namespace isolation for multi-tenancy, serverless scaling   |
| **AI Provider** | Google Gemini      | Free tier for portfolio use, consistent embedding + chat from same provider  |
| **Auth**        | Clerk              | Multi-tenant organizations out of the box, webhook-driven sync               |
| **Storage**     | AWS S3             | Presigned URLs for direct browser uploads, no backend file proxying          |
| **Streaming**   | Server-Sent Events | Native browser support, simpler than WebSockets for unidirectional streaming |

---

## 🛠️ Technology Stack

| Layer               | Technology                                          | Version                           |
| ------------------- | --------------------------------------------------- | --------------------------------- |
| **Frontend**        | Next.js, React, TypeScript, Tailwind CSS, ShadCN UI | 15.x, 19.x                        |
| **Backend**         | Express.js, Node.js, TypeScript                     | 5.x, 24.x                         |
| **Database**        | PostgreSQL + Prisma ORM                             | 16, 7.x                           |
| **Vector DB**       | Pinecone (Serverless)                               | 7.x SDK                           |
| **Queue**           | BullMQ + Redis/Valkey                               | 5.x                               |
| **Storage**         | AWS S3 (Presigned Uploads)                          | SDK v3                            |
| **AI**              | Google Gemini (Embeddings + Chat)                   | set by environment variables      |
| **Auth**            | Clerk (Multi-tenant)                                | `@clerk/express`, `@clerk/nextjs` |
| **CI/CD**           | GitHub Actions                                      | —                                 |
| **Deployment**      | Vercel (frontend) + Render (backend)                | —                                 |
| **Package Manager** | pnpm (Turborepo monorepo)                           | 11.3.0                            |

---

## 🚀 Deployment Architecture

```mermaid
flowchart LR
    subgraph Vercel["Vercel (Frontend)"]
        Next["Next.js SSR/SSG"]
    end

    subgraph Render["Render (Backend)"]
        Service["Web Service<br/>API + Worker Collocated"]
        RDB["Render PostgreSQL"]
        RRedis["Render Redis/Valkey"]
    end

    subgraph AWS["AWS"]
        S3B["S3 Bucket"]
    end

    subgraph Pinecone["Pinecone"]
        PCI["Serverless Index"]
    end

    User -->|HTTPS| Next
    Next -->|API Calls| Service
    User -->|Presigned URL| S3B
    Service --> RDB
    Service --> RRedis
    Service --> PCI
    Service --> S3B
```

The API and BullMQ worker run as a **collocated monolith** on a single Render Web Service to stay within free tier constraints. The `start:all` script applies pending database migrations, then runs both processes. If one of them ends, the other is stopped too, so that the host restarts the service.

---

## 🔒 Multi-Tenant Isolation

```mermaid
flowchart TD
    subgraph Clerk["Clerk Organizations"]
        Org1["Organization A"]
        Org2["Organization B"]
    end

    subgraph Middleware["injectTenantContext()"]
        TID["Resolve tenantId<br/>from Clerk orgId"]
    end

    subgraph Pinecone["Pinecone Index"]
        NS1["Namespace: org-a-uuid"]
        NS2["Namespace: org-b-uuid"]
    end

    subgraph Postgres["PostgreSQL"]
        D1["Org A's Documents<br/>organizationId filter"]
        D2["Org B's Documents<br/>organizationId filter"]
    end

    Org1 --> TID
    Org2 --> TID
    TID --> NS1
    TID --> NS2
    TID --> D1
    TID --> D2
```

**Isolation is enforced at three levels:**

1. **Authentication**: Clerk JWT tokens carry `orgId`. The `injectTenantContext` middleware resolves this to an internal `tenantId`.
2. **Database**: Every Prisma query filters by `organizationId`, preventing cross-tenant data access.
3. **Vector DB**: Pinecone namespaces provide hard isolation — a query only searches the namespace of the caller's organization. The chunk text is then read from PostgreSQL with the organization in the query, so a wrong match could not be shown either.

---

## 🧠 RAG Pipeline

```mermaid
sequenceDiagram
    participant User
    participant API
    participant Gemini as Gemini Embedding
    participant PC as Pinecone
    participant PG as PostgreSQL
    participant LLM as Gemini Chat

    User->>API: POST /api/chat { message, conversationId?, documentIds? }
    opt Follow-up question
        API->>LLM: Rewrite it so that it can be searched on its own
    end
    API->>Gemini: Embed query (768-dim)
    Gemini-->>API: query vector
    API->>PC: query(namespace=tenantId, topK=3)
    PC-->>API: matches[ {id, score} ]
    API->>PG: Hydrate chunks (content, page, document)
    PG-->>API: enriched chunks
    Note over API: Build numbered prompt<br/>[1] Source: doc.pdf, Page 5<br/>[2] Source: guide.pdf, Page 12
    API->>LLM: generateContentStream(prompt)
    loop Streaming
        LLM-->>API: text chunk
        API-->>User: SSE data: {text}
    end
    API-->>User: SSE data: {citations}
    API->>PG: Save question and answer
    API-->>User: SSE data: [DONE]
```

| Component         | Configuration                                             | Rationale                                            |
| ----------------- | --------------------------------------------------------- | ---------------------------------------------------- |
| **Chunking**      | 1000 chars, 200 overlap, RecursiveCharacterTextSplitter   | Optimal retrieval granularity without losing context |
| **Embeddings**    | Gemini `gemini-embedding-001`, 768 dimensions (default)   | Must match the dimension of the Pinecone index       |
| **Retrieval**     | Cosine similarity, top-K=3                                | Focused context, avoids diluting relevance           |
| **Prompt**        | Numbered sources, strict grounding, citation instructions | LLM references [1], [2] for traceable answers        |
| **Page Tracking** | Text collected per page while pdf-parse reads the file    | A chunk never spans two pages                        |

> 📖 Full deep-dive: [docs/rag-architecture.md](docs/rag-architecture.md)

### 🔄 End-to-End Chat Request Lifecycle

This sequence diagram traces the complete execution flow of a single user chat query—from frontend submission and Redis rate-limiting to Pinecone vector search, database hydration, streamed generation, and final interactive citation rendering:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant Browser as React / Next.js
    participant API as Express API
    participant Redis as Redis Cache
    participant Pinecone as Pinecone Vector DB
    participant PG as PostgreSQL
    participant Gemini as Gemini LLM

    User->>Browser: Types query & submits
    Browser->>API: POST /api/chat { message }
    API->>Redis: Check & increment rate limit
    Redis-->>API: Rate limit OK
    API->>Gemini: Embed query (gemini-embedding-001)
    Gemini-->>API: Query vector (768-dim)
    API->>Pinecone: Query matches in tenant namespace
    Pinecone-->>API: top-K chunk IDs & scores
    API->>PG: Hydrate chunks (with page numbers & doc metadata)
    PG-->>API: Enriched chunks
    API->>API: Set headers (text/event-stream, no-cache)
    API->>Gemini: generateContentStream(grounded prompt)
    loop Stream response text
        Gemini-->>API: Yield next text chunk
        API-->>Browser: SSE data: {"text": "..."}
        Browser->>User: Render incremental word tokens
    end
    API->>API: formatCitations(chunks) (deduped, 3-decimal rounded)
    API-->>Browser: SSE data: {"citations": [...]}
    API-->>Browser: SSE data: [DONE]
    Note over Browser: Close SSE connection
    Browser->>User: Render interactive citation badges & popover
```

---

## ⚙️ Queue Processing Architecture

```mermaid
flowchart LR
    Upload["POST /documents/upload/init"] --> S3["Direct S3 Upload<br/>(Presigned URL)"]
    S3 --> Process["POST /documents/:id/process"]
    Process --> Queue["BullMQ Queue<br/>document-ingestion"]
    Queue --> Worker["Ingestion Worker"]

    Worker --> Step1["1. Download from S3"]
    Step1 --> Step2["2. File → Text<br/>(separate process with limits)"]
    Step2 --> Step3["3. Text → Chunks<br/>(page-tracked)"]
    Step3 --> Step4["4. Chunks → Embeddings<br/>(Gemini, batches of 90)"]
    Step4 --> Step5["5. Upsert to Pinecone<br/>(batches of 100)"]
    Step5 --> Step6["6. Update status → INDEXED"]

    Worker -.->|"On failure"| Retry["Retry (3 attempts)<br/>Exponential backoff"]
```

**Job configuration:**

- **Attempts**: 3 with exponential backoff (2s, 4s, 8s)
- **Completed jobs**: Auto-cleaned after 24 hours
- **Failed jobs**: Retained for 7 days for debugging
- **Document status transitions**: `PENDING → PROCESSING → INDEXED` (or `FAILED`, with the reason and a retry button)
- **Abandoned uploads**: Removed after 24 hours

---

## 🔐 Security Considerations

| Layer                | Mechanism                                                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| **Auth**             | Clerk JWT verification on every protected route. Only owners and admins can share or delete                            |
| **CORS**             | Strict origin allowlist. Localhost only outside production                                                             |
| **Headers**          | Helmet on the API, own headers on the web app (its CSP is report-only for now)                                         |
| **Uploads**          | Presigned S3 URLs, signed for one type and size. The file is copied out of the link's reach before it is read          |
| **File Validation**  | PDF, .docx and .txt up to 50 MB. The content must match the type, and is read in a process with time and memory limits |
| **Tenant Isolation** | Namespace-level vector isolation + row-level DB filtering                                                              |
| **Rate Limiting**    | Redis sliding-window limits per tenant and per user, and per IP address on public routes                               |
| **Monthly Limits**   | 100 questions per workspace, 100 per person across all workspaces, 50 documents per workspace                          |
| **Input Validation** | Zod schemas for request bodies and the API's environment variables                                                     |
| **Error Handling**   | Structured error responses, no stack traces in production                                                              |
| **Correlation IDs**  | `X-Correlation-ID` header for tracing API requests                                                                     |

---

## 🤖 AI Design Decisions

### Why Gemini over OpenAI?

1. **Free tier**: No billing setup needed for portfolio-scale usage
2. **Single provider**: Same vendor for embeddings + chat reduces semantic mismatch
3. **Batch embeddings**: `batchEmbedContents` embeds 90 chunks per call. The free tier allows 100 per minute, so a long document waits for the limit and goes on (about a minute per 90 chunks), and 10 per minute stay free for questions
4. **Streaming**: Native `generateContentStream` for real-time SSE delivery

**Limits of the free tier** (embeddings, read from Gemini's own error messages in December 2026):

| Limit      | Value                                                     | When it is reached                                                  |
| ---------- | --------------------------------------------------------- | ------------------------------------------------------------------- |
| Per minute | 100 chunks or questions                                   | Documents wait and go on. Questions retry for a few seconds         |
| Per day    | 1,000 chunks or questions, reset at midnight Pacific time | Documents fail with "Please try again tomorrow". Questions fail too |

Both count for the whole Google project, so all workspaces share them. 1,000 chunks are about 250 full pages. Progress is not saved, so a document with more than 1,000 chunks cannot finish on the free tier.

### Why 1000-char chunks with 200 overlap?

- **1000 chars** (~250 tokens): Balances retrieval precision with context coherence
- **200 overlap** (20%): Prevents information loss at chunk boundaries
- **RecursiveCharacterTextSplitter**: Hierarchical splitting preserves paragraph/sentence boundaries

### Citation Design

Every AI response includes structured citations with:

- Document name and page number
- Chunk content preview
- Cosine similarity score
- The LLM is prompted to reference sources as `[1]`, `[2]` in its answer

---

## 💻 Local Development

### Prerequisites

- Node.js 24
- pnpm 11+
- Docker (for infrastructure services)

### Quick Start with Docker

```bash
# Clone the repo
git clone https://github.com/StrawHat-Luffyyy/docusense.git
cd docusense

# Create both settings files and fill them in
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

# Start all services
docker compose --env-file apps/web/.env.local up --build
```

This starts PostgreSQL and Redis, applies the migrations, then starts the API, worker and frontend. Clerk, S3, Gemini and Pinecone are real services and need your own keys. The bucket also needs a CORS policy, see [docs/s3-cors.json](docs/s3-cors.json).

### Manual Setup

```bash
# Install dependencies
pnpm install

# Set up environment variables
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
# Edit both files with your Clerk, AWS, Gemini, and Pinecone credentials

# Start PostgreSQL and Redis
docker compose up -d postgres redis

# Generate Prisma client
pnpm --filter @docusense/api exec prisma generate

# Run database migrations
pnpm --filter @docusense/api exec prisma migrate deploy

# Start development servers (API + Worker + Frontend)
pnpm dev
```

| Service    | URL                              |
| ---------- | -------------------------------- |
| Frontend   | http://localhost:3000            |
| API        | http://localhost:4000            |
| API Health | http://localhost:4000/api/health |

---

## 🚢 Deployment Guide

### Frontend (Vercel)

1. Import the repo in Vercel
2. Set root directory to `apps/web`
3. Configure environment variables:
   - `NEXT_PUBLIC_API_URL` → Render backend URL
   - `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
   - `CLERK_SECRET_KEY`
   - `STORAGE_ORIGIN` (optional) → origin of the bucket, for a stricter Content-Security-Policy

### Backend (Render)

1. Create a Web Service pointing to the repo
2. Set build command: `pnpm install && pnpm --filter @docusense/api exec prisma generate && pnpm --filter @docusense/api build`
3. Set start command: `pnpm --filter @docusense/api start:all`
   This applies pending migrations at every start, so back up the database before a release that has some
4. Configure the environment variables listed in [apps/api/.env.example](apps/api/.env.example). For a hosted database also check:
   - `DATABASE_SSL_CA` → certificate of a private CA, or `DATABASE_SSL=no-verify` if the host has none to offer
   - `TRUST_PROXY_HOPS` → number of proxies in front of the API, otherwise limits per IP address do not work

### Services

- **S3**: apply the CORS policy in [docs/s3-cors.json](docs/s3-cors.json) with your own origin, and add a lifecycle rule that expires the prefix `uploads/` after 2 days
- **Pinecone**: the dimension of the index must equal `EMBEDDING_DIMENSIONS` (default 768)
- **Clerk**: enable organizations, and send these events to `/api/webhooks/clerk`: `user.*`, `organization.*`, `organizationMembership.*`

---

## 🧪 Testing Strategy

```bash
# Run all tests
pnpm test

# Only the API, or only the web app
pnpm --filter @docusense/api test
pnpm --filter web test

# API with coverage, or in watch mode
pnpm --filter @docusense/api test:coverage
pnpm --filter @docusense/api test:watch
```

### Test Architecture

| Type                  | Scope                                                                               |
| --------------------- | ----------------------------------------------------------------------------------- |
| **Unit tests**        | Services, file reading, configuration, React components                             |
| **Integration tests** | API routes, ingestion, chat, and every route tried by somebody without rights to it |
| **End-to-end tests**  | The real API and worker on real PostgreSQL, Redis and S3-compatible storage         |

Clerk, Gemini and Pinecone are always faked, so no API keys are needed. The end-to-end tests are skipped unless local services are given, see [their README](apps/api/src/__tests__/e2e/README.md).

### RAG Evaluation

```bash
# Run retrieval quality evaluation
cd apps/api
npx tsx scripts/evaluate-rag.ts

# Custom top-K and dataset
npx tsx scripts/evaluate-rag.ts --topK 5 --dataset ./custom-dataset.json
```

Metrics: Recall@K, Keyword Hit Rate, Retrieval Accuracy, Average Similarity Score.

---

## 🏔️ Engineering Challenges

### 1. PDF Parsing & ESM Compatibility

**Problem**: `pdf-parse` is a CommonJS-only package. Our project uses ESM (`"type": "module"`), and `import pdfParse from "pdf-parse"` fails with `ERR_REQUIRE_ESM`.

**Root Cause**: `pdf-parse` v1.1.1 predates ESM adoption and has no ESM exports. The Node.js ESM loader refuses to `import` a CJS module that uses certain patterns.

**Investigation**: Tried dynamic `import()`, `@rollup/plugin-commonjs`, and alternative PDF libraries. Each had tradeoffs with bundle size or API compatibility.

**Solution**: Used Node.js `createRequire()` to construct a CJS-compatible `require()` function inside ESM:

```typescript
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");
```

**Lesson Learned**: ESM interop is a real production concern. `createRequire()` is the standard escape hatch, but long-term the dependency should be replaced with an ESM-native alternative.

---

### 2. Streaming SSE Implementation

**Problem**: Chat responses needed to stream in real-time, but Express error handling doesn't work once headers are sent. Mid-stream errors crashed the connection silently.

**Root Cause**: Express's error middleware only fires for errors thrown _before_ `res.writeHead()`. Once SSE headers are sent, any error in the async generator loop is unhandled.

**Investigation**: Observed that Gemini 503 errors during streaming left clients hanging. The `for await...of` loop would throw, but Express had already committed the response.

**Solution**: Wrapped the streaming loop in a try-catch that detects whether headers have been sent:

- **Pre-header errors**: Return standard JSON error response
- **Mid-stream errors**: Write an SSE error event (`data: {"error": "..."}`) then close the stream
- **503 retries**: Exponential backoff (1s, 2s, 4s) before the stream starts

**Lesson Learned**: Streaming responses require a fundamentally different error-handling strategy than request-response APIs. Always check `res.headersSent` before deciding the error format.

---

### 3. AI Provider Migration

**Problem**: Needed to choose between OpenAI, Cohere, and Google Gemini for embeddings and chat, balancing cost, quality, and portfolio demonstration value.

**Root Cause**: OpenAI requires a paid API key with billing setup. For a portfolio project, this creates a barrier for reviewers who want to run the code locally.

**Investigation**: Benchmarked Gemini's embedding quality against OpenAI `text-embedding-3-small`. For document Q&A workloads with the chunk sizes we use, the retrieval quality difference was negligible.

**Solution**: Chose Gemini for both embeddings (`gemini-embedding-001`, 768-dim) and chat (a Gemini Flash model, set by `GEMINI_CHAT_MODEL`). Key advantage: using the same provider for both reduces semantic mismatch between the embedding space and the model's understanding.

**Lesson Learned**: In production, the embedding model and the LLM don't need to be from the same provider — but consistency simplifies debugging and reduces one variable when tuning retrieval quality.

---

### 4. Multi-Tenant Vector Isolation

**Problem**: Multiple organizations share a single Pinecone index. A query from Organization A must never return documents from Organization B.

**Root Cause**: Pinecone's default querying searches the entire index. Without isolation, cosine similarity would happily match vectors across tenants.

**Investigation**: Evaluated two approaches:

- **Metadata filtering**: Add `tenantId` to vector metadata, filter at query time
- **Namespace isolation**: Use Pinecone namespaces (one per tenant)

**Solution**: Chose **namespace isolation**. Each organization gets its own namespace (`tenantId`). A query searches exactly one namespace, and the application takes its name from the verified session, never from the request.

**Lesson Learned**: For multi-tenant systems handling sensitive data, prefer hard isolation (namespaces, separate schemas) over soft isolation (metadata filters). The performance cost is negligible, but the security guarantee is absolute. Metadata filtering is a valid approach at massive scale (>10K tenants) where namespace limits apply.

---

### 5. Production Deployment on Free Tier

**Problem**: Render's free tier only allows one Web Service. The architecture requires both an Express API server and a BullMQ worker process.

**Root Cause**: BullMQ workers are long-running Node.js processes that listen for Redis queue events. They can't be invoked as serverless functions — they need persistent connections.

**Investigation**: Considered:

- Separate worker service ($7/month on Render)
- Lambda-based processing (latency, cold start issues)
- In-process worker (reliability concerns)

**Solution**: **Collocated monolith** — the `start:all` script runs both processes concurrently in a single container ([start-all.mjs](apps/api/bin/start-all.mjs)). It applies migrations first, passes stop signals on, and ends when either process ends.

The two are separate processes with their own Redis and PostgreSQL connections. BullMQ's built-in retry mechanism handles any processing failures.

**Lesson Learned**: Free tier constraints force creative architectural decisions. A collocated monolith is perfectly valid for low-to-medium traffic — microservice decomposition can come later when traffic justifies the cost. The key is designing the code so that splitting into separate services is a deployment-only change, not a code change.

---

## 🔮 Future Improvements

- **Hybrid Search**: Combine vector similarity with BM25 keyword search
- **Citation Highlighting**: Mark the cited passage in the PDF viewer, which opens at the cited page
- **OCR**: Read scanned PDFs without a text layer
- **Admin Dashboard**: Usage analytics, document management, member management
- **Webhook Event Log**: Audit trail for all Clerk webhook events
- **Custom Embedding Models**: Allow tenants to choose embedding dimensions/models

---

## 📄 License

MIT © [Krish Macwan](https://github.com/StrawHat-Luffyyy)
