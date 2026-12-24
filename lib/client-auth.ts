"use client";

import { createContext, useContext } from "react";
import { isAdminEmail } from "@/lib/auth-allowlist";

export { ADMIN_EMAILS } from "@/lib/auth-allowlist";

export interface BlogUser {
  id: string;
  primaryEmail: string | null;
  primaryEmailVerified: boolean;
  signOut: () => Promise<void>;
}

export const BlogUserContext = createContext<BlogUser | null | undefined>(undefined);

export function useBlogUser() {
  return useContext(BlogUserContext);
}

export async function syncFirebaseSession(idToken: string): Promise<void> {
  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (response.status === 403) throw new Error("FIREBASE_ACCOUNT_NOT_AUTHORIZED");
  if (!response.ok) throw new Error("Firebase session could not be created.");
}

export async function clearFirebaseSession(): Promise<void> {
  const response = await fetch("/api/auth/session", { method: "DELETE" });
  if (!response.ok) throw new Error("Firebase session could not be cleared.");
}

export function useCanShowAds(): boolean {
  const user = useBlogUser();
  return user !== undefined && !isAdminEmail(user?.primaryEmail);
}
