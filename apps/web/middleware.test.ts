import { NextRequest, type NextFetchEvent } from "next/server";
import { expect, test, vi } from "vitest";
import middleware, { config } from "./middleware";

const protect = vi.hoisted(() => vi.fn());
const session = vi.hoisted(() => ({ userId: null as string | null }));
const clerkRan = vi.hoisted(() => vi.fn());

// Keep Clerk's real route matching, and swap only the part that needs keys
vi.mock("@clerk/nextjs/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@clerk/nextjs/server")>()),
  clerkMiddleware:
    (handler: (auth: unknown, req: NextRequest) => unknown) =>
    (req: NextRequest) => {
      clerkRan();
      return handler(
        Object.assign(async () => session, { protect }),
        req,
      );
    },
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

test("the landing page sends signed-in users to the dashboard", async () => {
  // Names that Clerk uses, with and without its suffix
  const visit = (cookie = "__session_a1B2=token") =>
    middleware(
      new NextRequest("http://localhost:3000/", { headers: { cookie } }),
      {} as NextFetchEvent,
    );

  // Signed out, but the cookie is still there
  expect(await visit()).toBeUndefined();

  session.userId = "user_1";
  try {
    expect((await visit("__session=token"))?.status).toBe(307);
    const response = await visit();
    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe(
      "http://localhost:3000/dashboard",
    );
  } finally {
    session.userId = null;
  }
});

test("a new visitor sees the landing page without a trip to Clerk", async () => {
  clerkRan.mockClear();
  const response = await middleware(
    new NextRequest("http://localhost:3000/"),
    {} as NextFetchEvent,
  );
  expect(clerkRan).not.toHaveBeenCalled();
  expect(response?.headers.get("x-middleware-next")).toBe("1");
});

test("the middleware runs on pages and skips static files", () => {
  const pages = new RegExp(`^${config.matcher[0]}$`);
  expect(pages.test("/dashboard")).toBe(true);
  expect(pages.test("/_next/static/chunk.js")).toBe(false);
  expect(pages.test("/favicon.ico")).toBe(false);
});
