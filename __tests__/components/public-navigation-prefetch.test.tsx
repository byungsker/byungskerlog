import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("@/lib/client-auth", () => ({ useBlogUser: () => null }));
vi.mock("@/hooks/useScrollHeader", () => ({ useScrollHeader: () => true }));
vi.mock("@/components/common/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/components/analytics/VisitorCount", () => ({ VisitorCount: () => null }));
vi.mock("@/components/ui/SwipeDrawer", () => ({
  SwipeDrawer: ({ open, children }: { open: boolean; children: ReactNode }) => open ? <aside>{children}</aside> : null,
  SwipeDrawerHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SwipeDrawerContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("next/link", () => ({
  default: ({ prefetch, onClick, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => (
    <a {...props} data-prefetch={String(prefetch)} onClick={(event) => { event.preventDefault(); onClick?.(event); }} />
  ),
}));
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";

const paths = ["/posts", "/short-posts", "/series", "/books", "/tags", "/about"];

describe("공개 내비게이션의 자동 prefetch 제한", () => {
  it("헤더 데스크톱·푸터는 공개 목록과 홈을 미리 요청하지 않는다", () => {
    const { container } = render(<><Header /><Footer /></>);
    for (const path of ["/", ...paths]) {
      const links = container.querySelectorAll(`a[href="${path}"]`);
      expect(links.length).toBeGreaterThanOrEqual(2);
      for (const link of links) expect(link).toHaveAttribute("data-prefetch", "false");
    }
  });
  it("모바일 메뉴도 자동 요청 없이 링크 선택 시 닫힌다", () => {
    render(<Header />);
    fireEvent.click(screen.getByRole("button", { name: "메뉴 열기" }));
    const drawer = screen.getByRole("complementary");
    for (const path of paths) {
      const link = drawer.querySelector(`a[href="${path}"]`);
      expect(link).toHaveAttribute("data-prefetch", "false");
    }
    fireEvent.click(within(drawer).getByRole("link", { name: "Posts" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });
});
