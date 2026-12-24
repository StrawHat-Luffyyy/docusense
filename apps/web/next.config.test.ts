import { afterEach, expect, test, vi } from "vitest";
import nextConfig from "./next.config";

async function headersFor(source: string) {
  const rules = await nextConfig.headers!();
  const rule = rules.find((r) => r.source === source);
  return Object.fromEntries(rule!.headers.map((h) => [h.key, h.value]));
}

afterEach(() => vi.unstubAllEnvs());

test("pages cannot be framed or sniffed", async () => {
  const headers = await headersFor("/:path*");
  expect(headers["X-Frame-Options"]).toBe("DENY");
  expect(headers["X-Content-Type-Options"]).toBe("nosniff");
  expect(headers["Content-Security-Policy"]).toContain(
    "frame-ancestors 'none'",
  );
});

test("share links stay out of referrers and search engines", async () => {
  const headers = await headersFor("/shared/:path*");
  expect(headers["Referrer-Policy"]).toBe("no-referrer");
  expect(headers["X-Robots-Tag"]).toContain("noindex");
});

test("the policy allows exactly the configured API, bucket and Clerk hosts", async () => {
  vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/");
  vi.stubEnv("STORAGE_ORIGIN", "https://bucket.s3.us-east-1.amazonaws.com");
  vi.stubEnv(
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    `pk_live_${btoa("clerk.example.com$")}`,
  );
  const policy = (await headersFor("/:path*"))[
    "Content-Security-Policy-Report-Only"
  ];
  const connect = policy.split("; ").find((d) => d.startsWith("connect-src"));
  expect(connect).toBe(
    "connect-src 'self' https://api.example.com https://bucket.s3.us-east-1.amazonaws.com https://clerk.example.com https://clerk-telemetry.com",
  );
  expect(policy).not.toContain("unsafe-eval");
  // The document viewer frames files straight from the bucket
  const frame = policy.split("; ").find((d) => d.startsWith("frame-src"));
  expect(frame).toContain("https://bucket.s3.us-east-1.amazonaws.com");
});

test("a malformed Clerk key cannot inject into the policy", async () => {
  vi.stubEnv(
    "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
    `pk_test_${btoa("evil.example; script-src *$")}`,
  );
  const policy = (await headersFor("/:path*"))[
    "Content-Security-Policy-Report-Only"
  ];
  expect(policy).not.toContain("evil.example");
  expect(policy).toContain("https://*.clerk.accounts.dev");
});
