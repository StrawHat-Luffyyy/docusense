import { NextRequest, type NextFetchEvent } from "next/server";
import { expect, test, vi } from "vitest";
import middleware, { config } from "./middleware";

const protect = vi.hoisted(() => vi.fn());

// Keep Clerk's real route matching, and swap only the part that needs keys
vi.mock("@clerk/nextjs/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@clerk/nextjs/server")>()),
  clerkMiddleware:
    (handler: (auth: { protect: () => void }, req: NextRequest) => unknown) =>
    (req: NextRequest) =>
      handler({ protect }, req),
}));

async function isProtected(path: string) {
  protect.mockClear();
  await middleware(
    new NextRequest(`http://localhost:3000${path}`),
    {} as NextFetchEvent,
  );
  return protect.mock.calls.length > 0;
}

test.each([
  "/dashboard",
  "/dashboard/settings",
  "/documents/upload",
  "/a-page-added-later",
  "/shared",
])("%s needs a signed-in user", async (path) => {
  expect(await isProtected(path)).toBe(true);
});

test.each([
  "/",
  "/sign-in",
  "/sign-in/factor-two",
  "/sign-up",
  "/forgot-password",
  "/sso-callback",
  "/shared/abc123",
  "/api/public/documents/abc123",
  "/demo/rag-architecture.pdf",
])("%s is public", async (path) => {
  expect(await isProtected(path)).toBe(false);
});

test("the middleware runs on pages and skips static files", () => {
  const pages = new RegExp(`^${config.matcher[0]}$`);
  expect(pages.test("/dashboard")).toBe(true);
  expect(pages.test("/_next/static/chunk.js")).toBe(false);
  expect(pages.test("/favicon.ico")).toBe(false);
});
