/**
 * The real API and the real worker as their own processes, on real PostgreSQL,
 * Redis and S3 storage. Only Gemini, Pinecone and Clerk are fakes (fakes.ts).
 * How to run it: README.md in this folder.
 */
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { spawn, type ChildProcess } from "child_process";
import { createHash } from "crypto";
import { createWriteStream, type WriteStream } from "fs";
import { Redis } from "ioredis";
import net from "net";
import path from "path";
import { pathToFileURL } from "url";
import pg from "pg";
import { Webhook } from "svix";
import { Fakes, type Identity } from "./fakes.js";

const HERE = import.meta.dirname;
const API_ROOT = path.join(HERE, "../../..");
const LOCAL = ["127.0.0.1", "localhost"];
/** Not a secret: signs the webhooks of the tests */
const WEBHOOK_SECRET = `whsec_${Buffer.from("test-harness-only").toString("base64")}`;

export interface Settings {
  databaseUrl: string;
  redisUrl: string;
  s3Endpoint: string;
  s3Bucket: string;
  s3AccessKey: string;
  s3SecretKey: string;
}

/** Null unless every E2E_ setting is present. */
export function settingsFromEnv(): Settings | null {
  const names = {
    databaseUrl: "E2E_DATABASE_URL",
    redisUrl: "E2E_REDIS_URL",
    s3Endpoint: "E2E_S3_ENDPOINT",
    s3Bucket: "E2E_S3_BUCKET",
    s3AccessKey: "E2E_S3_ACCESS_KEY",
    s3SecretKey: "E2E_S3_SECRET_KEY",
  };
  const settings = Object.fromEntries(
    Object.entries(names).map(([key, name]) => [key, process.env[name]]),
  );
  if (Object.values(settings).some((value) => !value)) return null;
  for (const key of ["databaseUrl", "redisUrl", "s3Endpoint"]) {
    if (!LOCAL.includes(new URL(settings[key]!).hostname)) {
      throw new Error(`${key}: the harness only runs against this machine`);
    }
  }
  return settings as unknown as Settings;
}

/** A connection to a service that the tests can cut and restore. */
export class Proxy {
  private readonly sockets = new Set<net.Socket>();
  private server?: net.Server;
  port = 0;
  constructor(private readonly target: { host: string; port: number }) {}

  async up() {
    if (this.server) return;
    this.server = net.createServer((client) => {
      const upstream = net.connect(this.target);
      for (const [from, to] of [
        [client, upstream],
        [upstream, client],
      ]) {
        this.sockets.add(from);
        from.on("error", () => to.destroy());
        from.on("close", () => {
          this.sockets.delete(from);
          to.destroy();
        });
        from.pipe(to);
      }
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(this.port, "127.0.0.1", resolve),
    );
    this.port = (this.server.address() as net.AddressInfo).port;
  }

  async down() {
    const server = this.server;
    this.server = undefined;
    for (const socket of this.sockets) socket.destroy();
    if (server) await new Promise((resolve) => server.close(resolve));
  }
}

/** One of our own processes. Its output is kept and can go to a file. */
class Program {
  output = "";
  private child?: ChildProcess;
  constructor(
    private readonly args: string[],
    private readonly env: NodeJS.ProcessEnv,
    private readonly log?: WriteStream,
  ) {}

  get isRunning() {
    return !!this.child && this.child.exitCode === null && !this.child.killed;
  }
  get pid() {
    return this.child?.pid;
  }

  start() {
    this.output = "";
    // Runs in this folder, so that it can never pick up a real .env file
    this.child = spawn(process.execPath, this.args, {
      cwd: HERE,
      env: this.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    for (const stream of [this.child.stdout!, this.child.stderr!]) {
      stream.on("data", (data) => {
        this.output = (this.output + data).slice(-2_000_000);
        this.log?.write(data);
      });
    }
  }

  async waitFor(text: string, timeoutMs = 60_000) {
    await until(
      () => {
        if (this.child?.exitCode != null) {
          throw new Error(`Process ended:\n${this.output.slice(-3000)}`);
        }
        return this.output.includes(text);
      },
      timeoutMs,
      () => `"${text}" in:\n${this.output.slice(-3000)}`,
    );
  }

  /** Ends the process at once, as a crash or an out-of-memory kill does. */
  async kill() {
    const { child } = this;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGKILL");
    await ended;
  }
}

/** Repeats `check` until it returns something truthy, and returns that. */
export async function until<T>(
  check: () => T | Promise<T>,
  timeoutMs = 30_000,
  describe: () => string = () => String(check),
): Promise<NonNullable<T>> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Timed out: ${describe()}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const freePort = async () => {
  const probe = new Proxy({ host: "127.0.0.1", port: 1 });
  await probe.up();
  await probe.down();
  return probe.port;
};

export interface StackOptions {
  apiPort?: number;
  controlPort?: number;
  /** Browser origins that may call the API and the bucket */
  origins?: string[];
  /** Keep the database, bucket and queue of the last run */
  keepData?: boolean;
  logFile?: string;
  /** More settings for the API and worker */
  env?: Record<string, string>;
}

export async function startStack(
  settings: Settings,
  options: StackOptions = {},
) {
  const { origins = ["http://localhost:3000"], keepData = false } = options;
  const { logFile = process.env.E2E_LOG } = options;
  const log = logFile ? createWriteStream(logFile, { flags: "a" }) : undefined;

  // --- Database: created if needed, and used by one stack at a time ---
  const databaseUrl = new URL(settings.databaseUrl);
  const databaseName = databaseUrl.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(databaseName) || databaseName === "postgres") {
    throw new Error(`Give the harness a database of its own`);
  }
  const adminUrl = new URL(databaseUrl);
  adminUrl.pathname = "/postgres";
  const admin = new pg.Client(adminUrl.toString());
  await admin.connect();
  const lock = createHash("md5").update(databaseName).digest().readInt32LE();
  await admin.query("SELECT pg_advisory_lock($1)", [lock]);
  if (!keepData) {
    await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`);
  }
  const { rowCount } = await admin.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [databaseName],
  );
  if (!rowCount) await admin.query(`CREATE DATABASE "${databaseName}"`);

  const system = Object.fromEntries(
    ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "HOME", "USERPROFILE"].map(
      (name) => [name, process.env[name]],
    ),
  );
  const prismaCli = path.join(API_ROOT, "node_modules/prisma/build/index.js");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [prismaCli, "migrate", "deploy"], {
      cwd: API_ROOT,
      env: { ...system, DATABASE_URL: settings.databaseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`Migrations: ${output}`)),
    );
  });
  const sql = new pg.Pool({ connectionString: settings.databaseUrl, max: 4 });

  // --- Bucket ---
  const s3 = new S3Client({
    region: "us-east-1",
    endpoint: settings.s3Endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: settings.s3AccessKey,
      secretAccessKey: settings.s3SecretKey,
    },
  });
  const Bucket = settings.s3Bucket;
  await s3.send(new CreateBucketCommand({ Bucket })).catch((error) => {
    if (!/^BucketAlready/.test(error.name)) throw error;
  });
  await s3.send(
    new PutBucketCorsCommand({
      Bucket,
      CORSConfiguration: {
        CORSRules: [
          {
            AllowedOrigins: origins,
            AllowedMethods: ["GET", "PUT", "HEAD"],
            AllowedHeaders: ["*"],
            ExposeHeaders: ["ETag", "Content-Length", "Content-Range"],
          },
        ],
      },
    }),
  );
  const listFiles = async (prefix = ""): Promise<string[]> => {
    const keys: string[] = [];
    let ContinuationToken: string | undefined;
    do {
      const page = await s3.send(
        new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken }),
      );
      keys.push(...(page.Contents ?? []).map((object) => object.Key!));
      ContinuationToken = page.NextContinuationToken;
    } while (ContinuationToken);
    return keys;
  };
  const deleteFiles = async (keys: string[]) => {
    for (let i = 0; i < keys.length; i += 1000) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket,
          Delete: {
            Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })),
          },
        }),
      );
    }
  };
  if (!keepData) await deleteFiles(await listFiles());

  // --- Redis: only the numbered database that was given ---
  const redis = new Redis(settings.redisUrl, { maxRetriesPerRequest: 1 });
  if (!keepData) await redis.flushdb();

  // --- Fakes, proxies and our own processes ---
  const fakes = new Fakes();
  const controlPort = await fakes.start(options.controlPort);
  const redisUrl = new URL(settings.redisUrl);
  const proxies = {
    redis: new Proxy({
      host: redisUrl.hostname,
      port: Number(redisUrl.port || 6379),
    }),
    postgres: new Proxy({
      host: databaseUrl.hostname,
      port: Number(databaseUrl.port || 5432),
    }),
  };
  await Promise.all([proxies.redis.up(), proxies.postgres.up()]);
  const apiPort = options.apiPort ?? (await freePort());

  const through = (url: URL, proxy: Proxy) => {
    const copy = new URL(url);
    copy.hostname = "127.0.0.1";
    copy.port = String(proxy.port);
    return copy.toString();
  };
  const env: NodeJS.ProcessEnv = {
    ...system,
    NODE_ENV: "test",
    PORT: String(apiPort),
    ALLOW_ORIGINS: origins.join(","),
    FRONTEND_URL: "",
    DATABASE_URL: through(databaseUrl, proxies.postgres),
    DATABASE_SSL: "disable",
    REDIS_URL: through(redisUrl, proxies.redis),
    CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from("clerk.harness.invalid$").toString("base64")}`,
    CLERK_SECRET_KEY: "sk_test_harness",
    CLERK_JWT_KEY: fakes.jwtKey,
    CLERK_TELEMETRY_DISABLED: "1",
    CLERK_WEBHOOK_SECRET: WEBHOOK_SECRET,
    AWS_REGION: "us-east-1",
    AWS_ACCESS_KEY_ID: settings.s3AccessKey,
    AWS_SECRET_ACCESS_KEY: settings.s3SecretKey,
    AWS_S3_BUCKET: Bucket,
    AWS_S3_ENDPOINT: settings.s3Endpoint,
    GEMINI_API_KEY: "harness",
    PINECONE_API_KEY: "harness",
    PINECONE_INDEX: "harness",
    E2E_FAKES_URL: `http://127.0.0.1:${controlPort}`,
    ...options.env,
  };
  const program = (entry: string) =>
    new Program(
      [
        "--import",
        pathToFileURL(path.join(HERE, "redirect.mjs")).href,
        "--import",
        import.meta.resolve("tsx"),
        path.join(API_ROOT, entry),
      ],
      env,
      log,
    );
  const api = program("src/index.ts");
  const worker = program("src/workers/ingestion.worker.ts");
  const startApi = async () => {
    api.start();
    await api.waitFor("API server listening");
  };
  const startWorker = async () => {
    worker.start();
    await worker.waitFor("Worker listening");
  };

  const stop = async () => {
    await Promise.all([api.kill(), worker.kill()]);
    await Promise.all([proxies.redis.down(), proxies.postgres.down()]);
    await fakes.stop();
    await sql.end();
    redis.disconnect();
    s3.destroy();
    await admin.end();
    log?.end();
  };
  try {
    await Promise.all([startApi(), startWorker()]);
  } catch (error) {
    await stop();
    throw error;
  }

  const apiUrl = `http://127.0.0.1:${apiPort}`;
  /** Sends a Clerk event with a real svix signature. */
  const sendWebhook = async (
    type: string,
    data: unknown,
    { id = `msg_${Date.now()}`, secret = WEBHOOK_SECRET } = {},
  ) => {
    const now = new Date();
    const body = JSON.stringify({ object: "event", type, data });
    return fetch(`${apiUrl}/api/webhooks/clerk`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "svix-id": id,
        "svix-timestamp": String(Math.floor(now.getTime() / 1000)),
        "svix-signature": new Webhook(secret).sign(id, now, body),
      },
      body,
    });
  };

  return {
    apiUrl,
    controlPort,
    env,
    fakes,
    proxies,
    api: { program: api, start: startApi },
    worker: { program: worker, start: startWorker },
    sql,
    redis,
    s3: { client: s3, list: listFiles, delete: deleteFiles },
    sendWebhook,
    as: (who: Identity) => new Person(apiUrl, fakes.token(who)),
    stop,
  };
}

export type Stack = Awaited<ReturnType<typeof startStack>>;

export interface ChatResult {
  status: number;
  events: any[];
  /** The answer text put together */
  text: string;
  conversationId?: string;
  citations?: any[];
  isDone: boolean;
  body?: any;
}

/** Somebody who is signed in and uses the API. */
export class Person {
  constructor(
    private readonly apiUrl: string,
    readonly token: string,
  ) {}

  fetch(method: string, url: string, body?: unknown, signal?: AbortSignal) {
    return fetch(this.apiUrl + url, {
      method,
      signal,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async call(method: string, url: string, body?: unknown) {
    const res = await this.fetch(method, url, body);
    return { status: res.status, body: (await res.json()) as any };
  }

  async document(id: string) {
    const { body } = await this.call("GET", "/api/documents");
    return body.documents.find((d: any) => d.id === id);
  }

  /** Upload init and the signed PUT, as the browser does it. */
  async upload(filename: string, contentType: string, file: Buffer) {
    const init = await this.call("POST", "/api/documents/upload/init", {
      filename,
      contentType,
      sizeBytes: file.length,
    });
    if (init.status !== 200) throw new Error(JSON.stringify(init));
    const put = await fetch(init.body.uploadUrl, {
      method: "PUT",
      headers: { "content-type": contentType },
      body: new Uint8Array(file),
    });
    if (!put.ok) throw new Error(`PUT ${put.status}: ${await put.text()}`);
    return init.body.documentId as string;
  }

  async process(id: string) {
    return this.call("POST", `/api/documents/${id}/process`);
  }

  async waitForStatus(id: string, status: string, timeoutMs = 60_000) {
    let last: any;
    return until(
      async () => {
        // One user may send 300 requests a minute
        if (last) await new Promise((resolve) => setTimeout(resolve, 300));
        last = await this.document(id);
        return last?.status === status && last;
      },
      timeoutMs,
      () => `document to be ${status}, is ${JSON.stringify(last)}`,
    );
  }

  /** Uploads, processes and waits until the document can be searched. */
  async index(filename: string, contentType: string, file: Buffer) {
    const id = await this.upload(filename, contentType, file);
    const started = await this.process(id);
    if (started.status !== 202) throw new Error(JSON.stringify(started));
    await this.waitForStatus(id, "INDEXED");
    return id;
  }

  /** Asks and reads the whole answer. `onEvent` runs for every event. */
  async ask(
    message: string,
    more: {
      conversationId?: string;
      documentIds?: string[];
      signal?: AbortSignal;
      onEvent?: (event: any) => void;
    } = {},
  ): Promise<ChatResult> {
    const { signal, onEvent, ...body } = more;
    const res = await this.fetch(
      "POST",
      "/api/chat",
      { message, ...body },
      signal,
    );
    const result: ChatResult = {
      status: res.status,
      events: [],
      text: "",
      isDone: false,
    };
    if (!res.headers.get("content-type")?.includes("text/event-stream")) {
      result.body = await res.json();
      return result;
    }
    let rest = "";
    for await (const part of res.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + part).split("\n\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const data = line.replace(/^data: /, "");
        if (data === "[DONE]") {
          result.isDone = true;
          continue;
        }
        const event = JSON.parse(data);
        result.events.push(event);
        if (event.text) result.text += event.text;
        if (event.citations) result.citations = event.citations;
        result.conversationId ??= event.conversationId;
        onEvent?.(event);
      }
    }
    return result;
  }
}
