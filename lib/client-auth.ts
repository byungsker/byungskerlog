"use client";

import type { useUser } from "@stackframe/stack";
import { createContext, useContext } from "react";
import { isAdminEmail } from "@/lib/auth-allowlist";

export { ADMIN_EMAILS } from "@/lib/auth-allowlist";

export type BlogUser = ReturnType<typeof useUser>;

// undefined는 확인 중, null은 로그인하지 않은 상태입니다.
export const BlogUserContext = createContext<BlogUser | undefined>(null);

export function useBlogUser() {
  return useContext(BlogUserContext);
}

export function useCanShowAds(): boolean {
  const user = useBlogUser();
  return user !== undefined && !isAdminEmail(user?.primaryEmail);
}
