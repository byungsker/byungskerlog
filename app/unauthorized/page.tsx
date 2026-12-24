"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { useBlogUser } from "@/lib/client-auth";

export default function UnauthorizedPage() {
  const user = useBlogUser();
  const router = useRouter();
  const [hasFinished, setHasFinished] = useState(false);

  useEffect(() => {
    if (user === undefined) return;
    if (!user) return;

    let active = true;
    const deleteAndSignOut = async () => {
      try {
        await fetch("/api/auth/delete-unauthorized", { method: "POST" });
      } catch (error) {
        console.error("Failed to delete user:", error);
      }

      try {
        await user.signOut();
      } catch (error) {
        console.error("Failed to clear Firebase session:", error);
      }
      if (active) setHasFinished(true);
    };

    void deleteAndSignOut();
    return () => {
      active = false;
    };
  }, [user]);

  const handleGoToSignIn = () => {
    router.push("/handler/sign-in");
  };

  if (user === undefined || (user !== null && !hasFinished)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-muted border-t-primary" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background">
      <div className="space-y-6 p-8 text-center">
        <div className="text-6xl">🚫</div>
        <h1 className="text-2xl font-bold text-foreground">권한이 없는 계정입니다</h1>
        <p className="text-muted-foreground">
          이 계정으로는 접근할 수 없습니다.
          <br />
          허용된 계정으로 다시 로그인해 주세요.
        </p>
        <Button onClick={handleGoToSignIn} variant="default">
          로그인 페이지로 돌아가기
        </Button>
      </div>
    </div>
  );
}
