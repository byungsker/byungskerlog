import { NextRequest, NextResponse } from "next/server";
import { getAuthUserFromSession, FIREBASE_SESSION_COOKIE } from "@/lib/auth";
import { isAuthorizedAdmin } from "@/lib/auth";
import { isAuthorizedMember } from "@/lib/auth-allowlist";

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (
    pathname.startsWith("/handler") ||
    pathname.startsWith("/unauthorized") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt"
  ) {
    return NextResponse.next();
  }

  const sessionCookie = request.cookies.get(FIREBASE_SESSION_COOKIE)?.value;
  const user = await getAuthUserFromSession(sessionCookie);

  if (user && !isAuthorizedMember(user)) {
    return NextResponse.redirect(new URL("/unauthorized", request.url));
  }

  if (pathname.startsWith("/admin")) {
    if (!user) {
      const signInUrl = new URL("/handler/sign-in", request.url);
      signInUrl.searchParams.set("after", pathname);
      return NextResponse.redirect(signInUrl);
    }

    if (!isAuthorizedAdmin(user)) {
      return NextResponse.redirect(new URL("/unauthorized", request.url));
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\.png$|.*\\.jpg$|.*\\.jpeg$|.*\\.gif$|.*\\.svg$).*)",
  ],
};
