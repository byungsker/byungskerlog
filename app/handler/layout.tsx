import type { PropsWithChildren } from "react";
import { FirebaseClientContent } from "@/components/common/BlogAuthProvider";

export default function HandlerLayout({ children }: PropsWithChildren) {
  return <FirebaseClientContent>{children}</FirebaseClientContent>;
}
