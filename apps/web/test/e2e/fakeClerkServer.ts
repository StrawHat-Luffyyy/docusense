import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { parseSession, SESSION_COOKIE } from "./directory";

/** Stands in for "@clerk/nextjs/server". Only what the app uses. */
export async function auth() {
  const session = parseSession((await cookies()).get(SESSION_COOKIE)?.value);
  return { userId: session?.userId ?? null };
}

export function createRouteMatcher(routes: string[]) {
  const patterns = routes.map((route) => new RegExp(`^${route}$`));
  return ({ nextUrl }: NextRequest) =>
    patterns.some((pattern) => pattern.test(nextUrl.pathname));
}

const NOT_SIGNED_IN = Symbol("not signed in");

export function clerkMiddleware(
  handler: (
    auth: { protect: () => Promise<void> },
    req: NextRequest,
  ) => Promise<void>,
  { signInUrl }: { signInUrl: string },
) {
  return async (req: NextRequest) => {
    const isSignedIn = !!parseSession(req.cookies.get(SESSION_COOKIE)?.value);
    const protect = async () => {
      if (!isSignedIn) throw NOT_SIGNED_IN;
    };
    try {
      await handler({ protect }, req);
    } catch (error) {
      if (error !== NOT_SIGNED_IN) throw error;
      const url = new URL(signInUrl, req.url);
      url.searchParams.set("redirect_url", req.url);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  };
}
