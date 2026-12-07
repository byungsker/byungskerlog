"use client";

import { Suspense, useEffect, useState, useSyncExternalStore, type PropsWithChildren } from "react";
import { useUser } from "@stackframe/stack";
import { BlogUserContext, type BlogUser } from "@/lib/client-auth";
import { stackClientApp } from "@/stack/client";

const subscribe = () => () => {};

function useHydrated() {
  return useSyncExternalStore(subscribe, () => true, () => false);
}

export function StackClientContent({ children }: PropsWithChildren) {
  const hydrated = useHydrated();
  return stackClientApp && hydrated ? children : null;
}

function SyncStackUser({ onChange }: { onChange: (user: BlogUser) => void }) {
  const user = useUser();

  useEffect(() => {
    onChange(user);
  }, [onChange, user]);

  return null;
}

export function BlogAuthProvider({ enabled, children }: PropsWithChildren<{ enabled: boolean }>) {
  const [user, setUser] = useState<BlogUser>();
  const hydrated = useHydrated();

  return (
    <BlogUserContext.Provider value={enabled ? user : null}>
      {children}
      {enabled && hydrated && (
        <Suspense fallback={null}>
          <SyncStackUser onChange={setUser} />
        </Suspense>
      )}
    </BlogUserContext.Provider>
  );
}
