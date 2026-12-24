import { FirebaseSignIn } from "@/components/auth/FirebaseSignIn";

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function safeRedirectPath(value: string | string[] | undefined): string {
  const path = Array.isArray(value) ? value[0] : value;
  return path?.startsWith("/") && !path.startsWith("//") ? path : "/admin/write";
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams;
  return <FirebaseSignIn after={safeRedirectPath(params.after)} />;
}
