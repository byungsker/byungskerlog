"use client";

import { useState } from "react";
import { GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { Button } from "@/components/ui/Button";
import { firebaseClientAuth } from "@/lib/firebase/client";
import { syncFirebaseSession } from "@/lib/client-auth";

interface FirebaseSignInProps {
  after: string;
}

export function FirebaseSignIn({ after }: FirebaseSignInProps) {
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSignIn = async () => {
    if (!firebaseClientAuth) {
      setErrorMessage("Firebase Auth 설정을 불러오지 못했습니다.");
      return;
    }

    setIsSigningIn(true);
    setErrorMessage(null);

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const credential = await signInWithPopup(firebaseClientAuth, provider);
      await syncFirebaseSession(await credential.user.getIdToken());
      await signOut(firebaseClientAuth);
      window.location.assign(after);
    } catch (error) {
      console.error("Firebase sign-in failed:", error);
      try {
        await signOut(firebaseClientAuth);
      } catch (signOutError) {
        console.error("Firebase client sign-out failed:", signOutError);
      }
      setErrorMessage(
        error instanceof Error && error.message === "FIREBASE_ACCOUNT_NOT_AUTHORIZED"
          ? "이 계정은 로그인할 수 없습니다. 허용된 계정으로 로그인해 주세요."
          : "Google 로그인에 실패했습니다. 다시 시도해 주세요."
      );
      setIsSigningIn(false);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <section className="w-full max-w-sm space-y-6 rounded-xl border border-border bg-card p-8 text-center shadow-sm">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold">병스커로그 로그인</h1>
          <p className="text-sm text-muted-foreground">관리자 계정으로 로그인해 주세요.</p>
        </div>
        <Button className="w-full" onClick={handleSignIn} disabled={isSigningIn || !firebaseClientAuth}>
          {isSigningIn ? "로그인 중…" : "Google로 로그인"}
        </Button>
        {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
      </section>
    </main>
  );
}
