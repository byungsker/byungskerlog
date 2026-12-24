"use client";

import { useCallback, useEffect, useState, useSyncExternalStore, type PropsWithChildren } from "react";
import { BlogUserContext, clearFirebaseSession, type BlogUser } from "@/lib/client-auth";

const subscribe = () => () => {};

function useHydrated() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

export function FirebaseClientContent({ children }: PropsWithChildren) {
  const hydrated = useHydrated();
  return hydrated ? children : null;
}

export function BlogAuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<BlogUser | null>();

  const signOut = useCallback(async () => {
    try {
      await clearFirebaseSession();
    } finally {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) {
          if (active) setUser(null);
          return;
        }

        const data = (await response.json()) as {
          user: { id: string; primaryEmail: string | null; primaryEmailVerified: boolean };
        };
        if (active) setUser({ ...data.user, signOut });
      })
      .catch(() => {
        if (active) setUser(null);
      });

    return () => {
      active = false;
    };
  }, [signOut]);

  return <BlogUserContext.Provider value={user}>{children}</BlogUserContext.Provider>;
}
