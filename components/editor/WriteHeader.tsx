"use client";

import Link from "next/link";
import Image from "next/image";
import logoByungsker from "@/public/logo-byungsker.png";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { VisitorCount } from "@/components/analytics/VisitorCount";
import { useScrollHeader } from "@/hooks/useScrollHeader";
import { cn } from "@/lib/utils";

const navItems = [
  { label: "Post", href: "/posts" },
  { label: "Short", href: "/short-posts" },
  { label: "Series", href: "/series" },
  { label: "Tags", href: "/tags" },
  { label: "About", href: "/about" },
];

interface WriteHeaderProps {
  isEditMode: boolean;
  isLoading: boolean;
  isSavingDraft: boolean;
  isFetchingPost: boolean;
  onTempSave: () => void;
  onPublish: () => void;
  onExit: () => void;
}

export function WriteHeader({
  isEditMode,
  isLoading,
  isSavingDraft,
  isFetchingPost,
  onTempSave,
  onPublish,
  onExit,
}: WriteHeaderProps) {
  const pathname = usePathname();
  const isScrollVisible = useScrollHeader({ threshold: 30 });

  return (
    <header
      className={cn(
        "write-header-wrapper fixed top-0 left-0 right-0 z-50 w-full bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/60 transition-transform duration-300 ease-in-out",
        !isScrollVisible && "-translate-y-full"
      )}
    >
      <div className="write-main-header border-b border-border/40">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2 hover:opacity-80 transition-opacity"
            >
              <Image
                src={logoByungsker}
                alt="병스커 BLOG"
                width={144}
                height={20}
                className="logo-image h-5 w-auto shrink-0 rounded select-none"
                priority
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
              />
            </Link>

            <nav className="desktop-nav hidden md:flex items-center gap-6">
              {navItems.map((item) => {
                const isActive =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    className={cn(
                      "text-sm font-medium transition-colors hover:text-primary",
                      isActive ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <VisitorCount />
              <ThemeToggle />
            </nav>
          </div>
        </div>
      </div>

      <div className="write-sub-header border-b border-border bg-muted/30">
        <div className="container mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex h-12 items-center justify-between">
            <div className="write-header-left flex items-center gap-4">
              <Button
                variant="ghost"
                size="sm"
                onClick={onExit}
                className="gap-2"
              >
                <ArrowLeft className="h-4 w-4" />
                <span className="hidden sm:inline">나가기</span>
              </Button>
              <h1 className="text-sm font-medium text-muted-foreground">
                {isEditMode ? "글 수정" : "글쓰기"}
              </h1>
            </div>
            <div className="write-header-right flex items-center gap-2">
              {!isEditMode && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onTempSave}
                  disabled={isLoading || isSavingDraft}
                >
                  {isSavingDraft ? "저장 중..." : "임시저장"}
                </Button>
              )}
              <Button
                variant="default"
                size="sm"
                onClick={onPublish}
                disabled={isLoading || isFetchingPost}
              >
                {isEditMode ? "수정하기" : "출간하기"}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
