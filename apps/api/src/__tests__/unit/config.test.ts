import { describe, it, expect, vi, afterEach } from "vitest";
import { resolveDatabaseSsl } from "../../config/databaseSsl.js";

const LOCAL = "postgresql://u:p@localhost:5432/db";
const REMOTE = "postgresql://u:p@db.example.com:5432/db";

describe("resolveDatabaseSsl", () => {
  it.each([
    [LOCAL, {}, false],
    [REMOTE, {}, { rejectUnauthorized: true }],
    [`${REMOTE}?sslmode=require`, {}, { rejectUnauthorized: true }],
    [`${LOCAL}?sslmode=require`, {}, { rejectUnauthorized: true }],
    [`${REMOTE}?sslmode=no-verify`, {}, { rejectUnauthorized: false }],
    [`${REMOTE}?sslmode=disable`, {}, false],
    [REMOTE, { DATABASE_SSL: "no-verify" }, { rejectUnauthorized: false }],
    [REMOTE, { DATABASE_SSL: "disable" }, false],
    // The setting wins over the URL
    [
      `${REMOTE}?sslmode=no-verify`,
      { DATABASE_SSL: "verify" },
      { rejectUnauthorized: true },
    ],
    [
      REMOTE,
      { DATABASE_SSL_CA: "-----BEGIN-----\\nabc" },
      { rejectUnauthorized: true, ca: "-----BEGIN-----\nabc" },
    ],
  ] as const)("%s with %j", (url, settings, ssl) => {
    const result = resolveDatabaseSsl(url, settings);
    expect(result.ssl).toEqual(ssl);
    // pg would let sslmode in the URL override the ssl option
    expect(result.connectionString).not.toContain("sslmode");
  });
});

describe("env", () => {
  afterEach(() => vi.unstubAllEnvs());
  const load = async (vars: Record<string, string>) => {
    vi.resetModules();
    for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
    return import("../../config/env.js");
  };

  it("trusts one proxy in production, none otherwise, unless told", async () => {
    const hops = async (vars: Record<string, string>) =>
      (await load(vars)).env.TRUST_PROXY_HOPS;
    expect(await hops({ NODE_ENV: "test" })).toBe(0);
    expect(await hops({ NODE_ENV: "production" })).toBe(1);
    expect(await hops({ TRUST_PROXY_HOPS: "" })).toBe(1);
    expect(await hops({ TRUST_PROXY_HOPS: "0" })).toBe(0);
    expect(await hops({ TRUST_PROXY_HOPS: "3" })).toBe(3);
  });

  it("lets local pages call the API only outside production", async () => {
    vi.stubEnv("ALLOW_ORIGINS", undefined);
    const origins = async (NODE_ENV: string) =>
      (await load({ NODE_ENV, FRONTEND_URL: "" })).allowedOrigins;
    expect(await origins("production")).toEqual([
      "https://docusense-web-ten.vercel.app",
    ]);
    expect(await origins("development")).toEqual(["http://localhost:3000"]);
  });

  it("builds the origin list from the environment", async () => {
    const { allowedOrigins } = await load({
      NODE_ENV: "production",
      ALLOW_ORIGINS: "https://a.example, https://b.example",
      FRONTEND_URL: "",
    });
    expect(allowedOrigins).toEqual([
      "https://docusense-web-ten.vercel.app",
      "https://a.example",
      "https://b.example",
    ]);
  });
});

describe("getRedisConnectionOptions", () => {
  afterEach(() => vi.unstubAllEnvs());

  // Two environments on one Redis would otherwise take each other's jobs
  it.each([
    ["redis://localhost:6379", 0],
    ["redis://localhost:6379/", 0],
    ["rediss://user:p%40ss@redis.example.com:6380/3", 3],
  ])("uses the database number of %s for the queue", async (url, db) => {
    vi.resetModules();
    vi.stubEnv("REDIS_URL", url);
    const { getRedisConnectionOptions, redis } =
      await import("../../config/redis.js");
    expect(getRedisConnectionOptions().db).toBe(db);
    expect(redis.options.db ?? 0).toBe(db);
  });
});
