import { cookies } from "next/headers";
import { getAdminAuth } from "@/lib/firebase/admin";
import { isAdminEmail } from "@/lib/auth-allowlist";

export const FIREBASE_SESSION_COOKIE = "byungskerlog_session";
export const FIREBASE_SESSION_DURATION_MS = 5 * 24 * 60 * 60 * 1000;

export interface AuthenticatedUser {
  id: string;
  primaryEmail: string | null;
  primaryEmailVerified: boolean;
}

function toAuthenticatedUser(decoded: { uid: string; email?: string; email_verified?: boolean }): AuthenticatedUser {
  return {
    id: decoded.uid,
    primaryEmail: decoded.email ?? null,
    primaryEmailVerified: decoded.email_verified === true,
  };
}

export async function getAuthUserFromSession(sessionCookie?: string | null): Promise<AuthenticatedUser | null> {
  if (!sessionCookie) return null;

  try {
    const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
    return toAuthenticatedUser(decoded);
  } catch {
    return null;
  }
}

export async function getAuthUser(): Promise<AuthenticatedUser | null> {
  const cookieStore = await cookies();
  return getAuthUserFromSession(cookieStore.get(FIREBASE_SESSION_COOKIE)?.value);
}

export function isAuthorizedAdmin(user: AuthenticatedUser): boolean {
  return user.primaryEmailVerified && isAdminEmail(user.primaryEmail);
}
