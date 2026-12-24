import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import {
  NextResponse,
  type NextFetchEvent,
  type NextRequest,
} from "next/server";

// Every other page needs a signed-in user, so a new page is private by default
const isPublicRoute = createRouteMatcher([
  "/",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/forgot-password",
  "/sso-callback",
  "/shared/(.*)",
  // The document that the landing page cites
  "/demo/(.*)",
  // Forwarded to the API, which checks the token itself
  "/api/(.*)",
  "/robots.txt",
  "/sitemap.xml",
]);

const withClerk = clerkMiddleware(
  async (auth, req) => {
    if (req.nextUrl.pathname === "/") {
      const { userId } = await auth();
      if (userId) {
        return NextResponse.redirect(new URL("/dashboard", req.url));
      }
    }
    if (!isPublicRoute(req)) {
      await auth.protect(); // Redirects to sign-in if unauthenticated
    }
  },
  { signInUrl: "/sign-in", signUpUrl: "/sign-up" },
);

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  // With a development key, Clerk sends every new visitor to its own site and
  // back. The landing page only needs Clerk for somebody who has a session.
  const hasSession = req.cookies
    .getAll()
    .some(({ name }) => name.includes("session"));
  if (req.nextUrl.pathname === "/" && !hasSession) return NextResponse.next();

  return withClerk(req, event);
}

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    // Always run for API routes
    "/(api|trpc)(.*)",
  ],
};
