import path from "path";
import type { NextConfig } from "next";

const workspaceRoot = path.join(__dirname, "../..");

function originOf(url: string | undefined) {
  try {
    return url ? new URL(url).origin : undefined;
  } catch {
    return undefined;
  }
}

/** A Clerk publishable key is `pk_<env>_` + base64("<frontend api host>$"). */
function clerkOrigin(publishableKey: string | undefined) {
  const encoded = publishableKey?.match(/^pk_(?:test|live)_(.+)$/)?.[1];
  const host = encoded && Buffer.from(encoded, "base64").toString("latin1");
  return host && /^[a-z0-9.-]+\$$/i.test(host)
    ? `https://${host.slice(0, -1)}`
    : "https://*.clerk.accounts.dev";
}

function contentSecurityPolicy() {
  const isDev = process.env.NODE_ENV === "development";
  const api =
    originOf(process.env.NEXT_PUBLIC_API_URL) ?? "http://localhost:4000";
  const clerk = clerkOrigin(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  // Uploads go straight to the bucket, and PDFs are embedded from it.
  const storage =
    originOf(process.env.STORAGE_ORIGIN) ??
    "https://*.amazonaws.com https://*.r2.cloudflarestorage.com";
  const captcha = "https://challenges.cloudflare.com";

  return [
    "default-src 'self'",
    // Next.js inlines its bootstrap scripts, and pages are static, so no nonce.
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${clerk} ${captcha}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://img.clerk.com",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws:" : ""} ${api} ${storage} ${clerk} https://clerk-telemetry.com`,
    `frame-src 'self' ${storage} ${clerk} ${captcha}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}

const nextConfig: NextConfig = {
  // Pin the root so a lockfile in a parent folder is never picked up
  turbopack: { root: workspaceRoot },
  outputFileTracingRoot: workspaceRoot,
  // Only the Docker image needs this. It breaks `next start`, and on Windows it
  // needs the right to create symlinks.
  output: process.env.BUILD_STANDALONE ? "standalone" : undefined,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'",
          },
          // Report-Only until sign-in, upload and the PDF viewer have been
          // checked in a browser with real keys. Then merge it into the one above.
          {
            key: "Content-Security-Policy-Report-Only",
            value: contentSecurityPolicy(),
          },
        ],
      },
      {
        // The URL itself is the secret, so keep it out of referrers and search.
        source: "/shared/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
