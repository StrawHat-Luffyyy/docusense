/**
 * Stand-ins for Gemini, Pinecone and Clerk, as one HTTP server that speaks
 * their real wire formats, so the real SDKs of the API and worker run.
 *
 * Signing in: the API checks every session token for real, with a key pair
 * that is made here at start. Only `token()` can sign with it.
 */
import { createHash, createSign, generateKeyPairSync } from "crypto";
import http from "http";
import { setTimeout as sleep } from "timers/promises";

export interface Identity {
  userId: string;
  orgId?: string | null;
  /** As Clerk names it: "org:admin" or "org:member" */
  orgRole?: string | null;
  orgSlug?: string | null;
  orgName?: string | null;
  email?: string | null;
  name?: string | null;
}

export type Operation =
  | "embed"
  | "rewrite"
  | "answer"
  | "pinecone.query"
  | "pinecone.upsert"
  | "pinecone.delete"
  | "clerk";

/** What goes wrong with the next calls of one operation */
export interface Fault {
  status?: number;
  delayMs?: number;
  hang?: boolean;
  /** How many calls. Left out: until `clearFaults` */
  times?: number;
}

interface VectorRecord {
  id: string;
  values: number[];
  metadata?: Record<string, unknown>;
}

const DIMENSIONS = 768;
const MB = 1024 * 1024;
const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from has have how i in is it its my of on or our that the their there this to was we what when where which who will with you your".split(
    " ",
  ),
);

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** As in Google's errors */
    readonly details?: object[],
  ) {
    super(message);
  }
}

/** Switches such as "#slow" control the fake and are not part of the text */
const withoutSwitches = (text: string) => text.replace(/#[a-z]+/g, " ");

function words(text: string): string[] {
  return (
    withoutSwitches(text)
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.filter((word) => !STOP_WORDS.has(word))
      .map((word) => word.replace(/(?<=\w{3})(ing|ed|es|s|e)$/, "")) ?? []
  );
}

/** Texts that share words get vectors that point the same way. */
export function embed(text: string, dimensions = DIMENSIONS): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  vector[0] = 0.01; // never all zeros
  for (const word of words(text)) {
    const hash = createHash("md5").update(word).digest();
    for (let i = 0; i < 4; i++) {
      const sign = hash[i * 4 + 3] & 1 ? 1 : -1;
      vector[hash.readUIntLE(i * 4, 3) % dimensions] += sign;
    }
  }
  // Not of length 1, like the real model at this size, with as many digits
  const length = Math.hypot(...vector) * 1.5;
  return vector.map((v, i) =>
    Number((v / length + ((i % 7) - 3) * 1.2345e-5).toPrecision(8)),
  );
}

const dot = (a: number[], b: number[]) =>
  a.reduce((sum, value, i) => sum + value * b[i], 0);

function matchesFilter(
  metadata: Record<string, unknown> = {},
  filter: Record<string, unknown> = {},
): boolean {
  return Object.entries(filter).every(([key, want]) => {
    if (typeof want !== "object") return metadata[key] === want;
    const [[operator, value]] = Object.entries(want as object);
    if (operator === "$eq") return metadata[key] === value;
    if (operator === "$in") return value.includes(metadata[key]);
    throw new HttpError(400, `Fake Pinecone does not know ${operator}`);
  });
}

/** The sentence of a source that shares the most words with the question. */
function bestSentence(content: string, question: string): string {
  const asked = new Set(words(question));
  const score = (s: string) => words(s).filter((w) => asked.has(w)).length;
  return content
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+/)
    .reduce((best, s) => (score(s) > score(best) ? s : best))
    .slice(0, 300);
}

function composeAnswer(prompt: string, question: string): string {
  const sources = [
    ...prompt.matchAll(
      /<(source_\w+) number="(\d+)">\nFile: (.*)\n([\s\S]*?)\n<\/\1>/g,
    ),
  ].map(([, , number, file, content]) => ({ number, file, content }));
  if (sources.length === 0) {
    return "I cannot answer this based on the provided documents.";
  }
  const [first, second] = sources;
  const cite = (n: string) => (question.includes("#uncited") ? "" : ` [${n}]`);
  let answer = `According to ${first.file}: ${bestSentence(first.content, question)}${cite(first.number)}`;
  if (second) answer += `\n\nSee also ${second.file}${cite(second.number)}.`;
  if (question.includes("#long")) {
    for (let i = 1; i <= 60; i++) {
      answer += `\n\n**Point ${i}.** ${first.content.replace(/\s+/g, " ").slice(0, 250)}${cite(first.number)}`;
    }
  }
  return answer;
}

export class Fakes {
  /** Pinecone namespace -> vector id -> vector */
  readonly namespaces = new Map<string, Map<string, VectorRecord>>();
  /** Every call, newest last. `body` is the parsed request. */
  readonly calls: { operation: Operation; body: any }[] = [];
  /** Largest upsert so far, to compare with Pinecone's limit of 2 MB */
  largestUpsertBytes = 0;
  readonly jwtKey: string;

  private readonly users = new Map<string, object>();
  private readonly organizations = new Map<string, object>();
  private readonly faults = new Map<Operation, Fault>();
  private readonly signingKey;
  private readonly server = http.createServer((req, res) => {
    void this.handle(req, res).catch((error) => {
      if (res.headersSent) return res.destroy();
      const status = error instanceof HttpError ? error.status : 500;
      this.json(res, status, {
        error: {
          code: status,
          message: String(error.message),
          status: "FAKE",
          details: error.details,
        },
        // Clerk's shape
        errors: [{ code: "fake", message: String(error.message) }],
      });
    });
  });
  /** Like Gemini's limit per minute. It counts texts, not requests. */
  embedLimit?: { texts: number; windowMs: number };
  private embedded: { at: number; texts: number }[] = [];
  /** Extra routes of the long-running server */
  control?: (path: string, body: any) => Promise<unknown>;

  constructor() {
    const { publicKey, privateKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    this.signingKey = privateKey;
    this.jwtKey = publicKey.export({ type: "spki", format: "pem" }).toString();
  }

  async start(port = 0): Promise<number> {
    await new Promise<void>((resolve, reject) => {
      this.server.once("error", reject).listen(port, "127.0.0.1", resolve);
    });
    return (this.server.address() as { port: number }).port;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  setFault(operation: Operation, fault: Fault) {
    this.faults.set(operation, { ...fault });
  }
  clearFaults() {
    this.faults.clear();
  }

  /** Vectors of one document, or all of a tenant */
  vectors(tenantId: string, documentId?: string): VectorRecord[] {
    const all = [...(this.namespaces.get(tenantId)?.values() ?? [])];
    return documentId
      ? all.filter((v) => v.metadata?.documentId === documentId)
      : all;
  }

  /** Makes Clerk know the user and organization, without a token. */
  register(who: Identity) {
    const { userId, orgId } = who;
    const [first, ...rest] = (who.name ?? `User ${userId}`).split(" ");
    this.users.set(userId, {
      object: "user",
      id: userId,
      first_name: first,
      last_name: rest.join(" ") || null,
      image_url: "",
      primary_email_address_id: "idn_1",
      email_addresses: [
        {
          object: "email_address",
          id: "idn_1",
          email_address: who.email ?? `${userId}@example.test`,
          verification: { status: "verified", strategy: "email_code" },
          linked_to: [],
        },
      ],
      phone_numbers: [],
      web3_wallets: [],
      external_accounts: [],
    });
    if (orgId) {
      this.organizations.set(orgId, {
        object: "organization",
        id: orgId,
        name: who.orgName ?? who.orgSlug ?? orgId,
        slug: who.orgSlug ?? orgId.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
        image_url: "",
      });
    }
  }

  /** Clerk answers 404 for this user or organization from now on. */
  forget(id: string) {
    this.users.delete(id);
    this.organizations.delete(id);
  }

  /** A session token as Clerk issues them (version 2). */
  token(who: Identity, lifetimeSec = 12 * 3600): string {
    this.register(who);
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = encode({
      v: 2,
      iss: "https://clerk.harness.invalid",
      sub: who.userId,
      sid: `sess_${who.userId}`,
      sts: "active",
      iat: now - 5,
      nbf: now - 5,
      exp: now + lifetimeSec,
      ...(who.orgId && {
        o: {
          id: who.orgId,
          slg:
            who.orgSlug ?? who.orgId.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          rol: (who.orgRole ?? "org:member").replace(/^org:/, ""),
        },
      }),
    });
    const head = encode({
      alg: "RS256",
      typ: "JWT",
      kid: "ins_harness",
      cat: "cl_B7d4PD111AAA", // how Clerk marks a session token
    });
    const signature = createSign("RSA-SHA256")
      .update(`${head}.${claims}`)
      .sign(this.signingKey, "base64url");
    return `${head}.${claims}.${signature}`;
  }

  private json(res: http.ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  }

  /** Records the call and applies the fault that is set for it. */
  private async begin(operation: Operation, body: any) {
    this.calls.push({ operation, body });
    if (this.calls.length > 2000) this.calls.shift();
    const fault = this.faults.get(operation);
    if (!fault) return;
    if (fault.times !== undefined && --fault.times <= 0) {
      this.faults.delete(operation);
    }
    if (fault.delayMs) await sleep(fault.delayMs);
    if (fault.hang) await new Promise(() => {});
    if (fault.status) throw new HttpError(fault.status, "Fault of the fake");
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse) {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part);
    const raw = Buffer.concat(parts);
    const { pathname } = new URL(req.url!, "http://fakes");

    // Only the browser-facing part answers other origins
    if (pathname === "/token" || pathname.startsWith("/control/")) {
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("access-control-allow-headers", "content-type");
      if (req.method === "OPTIONS") return void res.writeHead(204).end();
    }
    const body = raw.length > 0 ? JSON.parse(raw.toString()) : {};

    if (pathname === "/token") {
      return this.json(res, 200, { token: this.token(body) });
    }
    if (pathname.startsWith("/control/") && this.control) {
      return this.json(res, 200, (await this.control(pathname, body)) ?? {});
    }
    if (pathname.startsWith("/gemini/"))
      return this.gemini(pathname, body, res);
    if (pathname.startsWith("/pinecone/")) {
      const answer = await this.pinecone(pathname, body, raw.length, req);
      return this.json(res, 200, answer);
    }
    if (pathname.startsWith("/clerk/")) {
      await this.begin("clerk", { pathname });
      const [, kind, id] = pathname.match(/\/v1\/(\w+)\/([^/]+)$/) ?? [];
      const known = kind === "users" ? this.users : this.organizations;
      const found = known.get(decodeURIComponent(id ?? ""));
      if (!found) throw new HttpError(404, "not found");
      return this.json(res, 200, found);
    }
    throw new HttpError(404, `No fake for ${pathname}`);
  }

  // --- Gemini ---

  /** Refuses what does not fit as a whole and does not count it, like Gemini. */
  private checkEmbedLimit(texts: number) {
    if (!this.embedLimit) return;
    const { texts: limit, windowMs } = this.embedLimit;
    const now = Date.now();
    this.embedded = this.embedded.filter((e) => e.at > now - windowMs);
    const used = this.embedded.reduce((sum, e) => sum + e.texts, 0);
    if (used + texts > limit) {
      const seconds = (this.embedded[0].at + windowMs - now) / 1000;
      throw new HttpError(429, "You exceeded your current quota", [
        {
          "@type": "type.googleapis.com/google.rpc.QuotaFailure",
          violations: [
            {
              quotaId:
                "EmbedContentRequestsPerMinutePerUserPerProjectPerModel-FreeTier",
              quotaValue: String(limit),
            },
          ],
        },
        {
          "@type": "type.googleapis.com/google.rpc.RetryInfo",
          retryDelay: `${Math.ceil(seconds)}s`,
        },
      ]);
    }
    this.embedded.push({ at: now, texts });
  }

  private async gemini(path: string, body: any, res: http.ServerResponse) {
    if (path.endsWith(":batchEmbedContents")) {
      await this.begin("embed", body);
      if (body.requests.length > 100) {
        throw new HttpError(400, "at most 100 requests can be in one batch");
      }
      this.checkEmbedLimit(body.requests.length);
      return this.json(res, 200, {
        embeddings: body.requests.map((request: any) => ({
          values: embed(
            request.content.parts.map((p: any) => p.text).join(" "),
            request.outputDimensionality,
          ),
        })),
      });
    }

    const texts: string[] = body.contents[0].parts.map((p: any) => p.text);
    const question = texts.at(-1)!.replace(/^Question: /, "");
    if (path.endsWith(":generateContent")) {
      await this.begin("rewrite", body);
      const earlier = [...texts[0].matchAll(/^User: (.*)$/gm)].at(-1)?.[1];
      const text = `${question} (about: ${withoutSwitches(earlier ?? "")})`;
      return this.json(res, 200, this.candidate(text, "STOP"));
    }
    if (path.endsWith(":streamGenerateContent")) {
      await this.begin("answer", body);
      return this.streamAnswer(texts[0], question, res);
    }
    throw new HttpError(404, `No fake for ${path}`);
  }

  private candidate(text: string, finishReason?: string) {
    return {
      candidates: [
        {
          index: 0,
          content: { role: "model", ...(text && { parts: [{ text }] }) },
          ...(finishReason && { finishReason }),
        },
      ],
    };
  }

  private async streamAnswer(
    prompt: string,
    question: string,
    res: http.ServerResponse,
  ) {
    const has = (name: string) => question.includes(`#${name}`);
    if (has("overloaded")) throw new HttpError(503, "The model is overloaded");

    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (event: object) =>
      res.write(`data: ${JSON.stringify(event)}\r\n\r\n`);
    if (has("noanswer")) {
      send(this.candidate("", "SAFETY"));
      return void res.end();
    }

    const pieces = composeAnswer(prompt, question).match(/(\S+\s*){1,4}/g)!;
    for (const [i, piece] of pieces.entries()) {
      if (res.destroyed) return;
      if (has("broken") && i >= pieces.length / 2) return void res.destroy();
      if (has("hang") && i === 2) return; // stays open and silent
      send(this.candidate(piece));
      await sleep(has("slow") ? 500 : 20);
    }
    send(this.candidate("", "STOP"));
    res.end();
  }

  // --- Pinecone ---

  private async pinecone(
    path: string,
    body: any,
    bytes: number,
    req: http.IncomingMessage,
  ) {
    const [, name] = path.match(/^\/pinecone\/indexes\/([^/]+)$/) ?? [];
    if (name) {
      return {
        name,
        dimension: DIMENSIONS,
        metric: "cosine",
        vector_type: "dense",
        host: `http://${req.headers.host}/pinecone`,
        spec: { serverless: { cloud: "aws", region: "us-east-1" } },
        status: { ready: true, state: "Ready" },
      };
    }

    const namespace: string = body.namespace ?? "";
    const vectors = this.namespaces.get(namespace);
    switch (path) {
      case "/pinecone/vectors/upsert": {
        this.largestUpsertBytes = Math.max(this.largestUpsertBytes, bytes);
        await this.begin("pinecone.upsert", { namespace, bytes });
        if (bytes > 2 * MB) {
          throw new HttpError(400, `Request size ${bytes} exceeds 2097152`);
        }
        const target = vectors ?? new Map<string, VectorRecord>();
        for (const vector of body.vectors as VectorRecord[]) {
          if (vector.values.length !== DIMENSIONS) {
            throw new HttpError(400, "Vector dimension does not match");
          }
          if (JSON.stringify(vector.metadata ?? {}).length > 40 * 1024) {
            throw new HttpError(400, "Metadata is larger than 40 KB");
          }
          target.set(vector.id, vector);
        }
        this.namespaces.set(namespace, target);
        return { upsertedCount: body.vectors.length };
      }
      case "/pinecone/vectors/delete":
        await this.begin("pinecone.delete", body);
        if (body.ids?.length > 1000) {
          throw new HttpError(400, "At most 1000 ids can be deleted at once");
        }
        if (!vectors) {
          if (body.deleteAll) throw new HttpError(404, "Namespace not found");
          return {};
        }
        if (body.deleteAll) this.namespaces.delete(namespace);
        for (const id of body.ids ?? []) vectors.delete(id);
        return {};
      case "/pinecone/query":
        await this.begin("pinecone.query", body);
        if (body.vector.length !== DIMENSIONS) {
          throw new HttpError(400, "Vector dimension does not match");
        }
        return {
          namespace,
          matches: [...(vectors?.values() ?? [])]
            .filter((v) => matchesFilter(v.metadata, body.filter))
            .map((v) => ({
              id: v.id,
              score:
                dot(v.values, body.vector) /
                (Math.hypot(...v.values) * Math.hypot(...body.vector)),
              ...(body.includeMetadata && { metadata: v.metadata }),
            }))
            .sort((a, b) => b.score - a.score)
            .slice(0, body.topK),
        };
    }
    throw new HttpError(404, `No fake for ${path}`);
  }
}
