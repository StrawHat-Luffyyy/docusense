import { NextResponse, type NextRequest } from "next/server";
import { parseSession, SESSION_COOKIE } from "./directory";

/* Stands in for "@clerk/nextjs/server". Only what the app uses. */

export function createRouteMatcher(routes: string[]) {
  const patterns = routes.map((route) => new RegExp(`^${route}$`));
  return ({ nextUrl }: NextRequest) =>
    patterns.some((pattern) => pattern.test(nextUrl.pathname));
}

const NOT_SIGNED_IN = Symbol("not signed in");

export function clerkMiddleware(
  handler: (
    auth: (() => Promise<{ userId: string | null }>) & {
      protect: () => Promise<void>;
    },
    req: NextRequest,
  ) => Promise<NextResponse | void>,
  { signInUrl }: { signInUrl: string },
) {
  return async (req: NextRequest) => {
    const session = parseSession(req.cookies.get(SESSION_COOKIE)?.value);
    const protect = async () => {
      if (!session) throw NOT_SIGNED_IN;
    };
    const auth = async () => ({ userId: session?.userId ?? null });
    try {
      const response = await handler(Object.assign(auth, { protect }), req);
      if (response) return response;
    } catch (error) {
      if (error !== NOT_SIGNED_IN) throw error;
      const url = new URL(signInUrl, req.url);
      url.searchParams.set("redirect_url", req.url);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  };
}
