import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

const navigationMocks = vi.hoisted(() => ({
  permanentRedirect: vi.fn((destination: string) => {
    throw new Error(`redirect:${destination}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("not-found");
  }),
}));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("next/navigation", () => navigationMocks);
vi.mock("@/components/post/PostDetailLoader", () => ({ PostDetailLoader: () => null }));
vi.mock("@/components/skeleton/PostDetailSkeleton", () => ({ PostDetailSkeleton: () => null }));

import PostPage, { generateMetadata } from "@/app/posts/[slug]/page";
import ShortPostPage from "@/app/short/[slug]/page";
import { validateHeaderValue } from "node:http";

describe("중복 LONG 포스트 URL 통합", () => {
  beforeEach(() => {
    resetPrismaMocks();
    navigationMocks.permanentRedirect.mockClear();
    navigationMocks.notFound.mockClear();
  });

  it("중복 slug를 DB 조회 전에 대표 URL로 영구 리다이렉트한다", async () => {
    await expect(
      PostPage({ params: Promise.resolve({ slug: encodeURIComponent("웹앱에서-스플래시-스크린-만들기") }) })
    ).rejects.toThrow("redirect:/posts/web-app-splash-screen");

    expect(navigationMocks.permanentRedirect).toHaveBeenCalledWith("/posts/web-app-splash-screen");
    expect(mockPrisma.post.findFirst).not.toHaveBeenCalled();
  });

  it("중복 slug 메타데이터를 noindex와 대표 canonical로 고정한다", async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: encodeURIComponent("웹앱에서-스플래시-스크린-만들기") }),
    });

    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(metadata.alternates).toEqual({ canonical: "https://blog.byungsker.com/posts/web-app-splash-screen" });
    expect(mockPrisma.post.findFirst).not.toHaveBeenCalled();
  });
});

describe("한글 redirect의 Location 헤더", () => {
  beforeEach(() => {
    resetPrismaMocks();
    navigationMocks.permanentRedirect.mockClear();
  });

  it.each([
    ["장문에서 짧은 글", PostPage, "SHORT", "/short"],
    ["장문 별칭", PostPage, "LONG", "/posts"],
    ["짧은 글 별칭", ShortPostPage, "SHORT", "/short"],
  ] as const)("%s: 한글 경로를 안전한 Location으로 인코딩한다", async (_case, page, type, prefix) => {
    const slug = "한글-게시물";
    const destination = `${prefix}/${encodeURIComponent(slug)}`;
    mockPrisma.post.findFirst.mockResolvedValueOnce({ slug, type });

    await expect(page({ params: Promise.resolve({ slug: "old-slug" }) })).rejects.toThrow(
      `redirect:${destination}`
    );

    const location = navigationMocks.permanentRedirect.mock.calls[0][0];
    expect(location).toBe(destination);
    expect(() => validateHeaderValue("Location", location)).not.toThrow();
  });
});
