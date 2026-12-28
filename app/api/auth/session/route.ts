import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase/admin";
import {
  FIREBASE_SESSION_COOKIE,
  FIREBASE_SESSION_DURATION_MS,
  getAuthUser,
} from "@/lib/auth";
import { isAuthorizedMember } from "@/lib/auth-allowlist";

function isSameOriginJsonRequest(request: NextRequest): boolean {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true;

  try {
    if (new URL(origin).origin === new URL(request.url).origin) return true;
  } catch {
    return false;
  }

  // App Hosting may expose its internal run.app URL to Next.js instead of the browser-facing origin.
  return request.headers.get("sec-fetch-site") === "same-origin";
}

function setSessionCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(FIREBASE_SESSION_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge,
  });
}

export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json(
    { user },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function POST(request: NextRequest) {
  if (!isSameOriginJsonRequest(request)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as { idToken?: unknown };
    if (typeof body.idToken !== "string" || !body.idToken) {
      return NextResponse.json({ error: "A Firebase ID token is required" }, { status: 400 });
    }

    const auth = getAdminAuth();
    const decodedToken = await auth.verifyIdToken(body.idToken, true);
    if (
      !isAuthorizedMember({
        primaryEmail: decodedToken.email,
        primaryEmailVerified: decodedToken.email_verified,
      })
    ) {
      return NextResponse.json({ error: "This account is not authorized" }, { status: 403 });
    }

    const authTimeMs = decodedToken.auth_time * 1_000;
    if (!Number.isFinite(authTimeMs) || Date.now() - authTimeMs > 5 * 60 * 1_000) {
      return NextResponse.json({ error: "Recent authentication is required" }, { status: 401 });
    }

    const sessionCookie = await auth.createSessionCookie(body.idToken, { expiresIn: FIREBASE_SESSION_DURATION_MS });
    const response = NextResponse.json({ success: true });
    setSessionCookie(response, sessionCookie, Math.floor(FIREBASE_SESSION_DURATION_MS / 1_000));
    return response;
  } catch {
    return NextResponse.json({ error: "Firebase authentication failed" }, { status: 401 });
  }
}

export async function DELETE(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "Invalid request" }, { status: 403 });
  }

  const response = NextResponse.json({ success: true });
  setSessionCookie(response, "", 0);
  return response;
}
