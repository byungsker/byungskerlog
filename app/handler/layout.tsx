import type { PropsWithChildren } from "react";
import { StackClientContent } from "@/components/common/BlogAuthProvider";

export default function HandlerLayout({ children }: PropsWithChildren) {
  return <StackClientContent>{children}</StackClientContent>;
}
