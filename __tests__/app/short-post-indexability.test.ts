import { beforeEach, describe, expect, it, vi } from "vitest";
const { findMany, cacheConfig } = vi.hoisted(() => ({
  findMany: vi.fn(),
  cacheConfig: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { post: { findMany } } }));
vi.mock("@/components/short-post/ShortPostsPageLoader", () => ({
  ShortPostsPageLoader: () => null,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => Promise<boolean>, key: string[], options: unknown) => {
    cacheConfig(key, options);
    return fn;
  },
}));
import { generateMetadata } from "@/app/short-posts/page";

describe("짧은 글 목록 indexability", () => {
  beforeEach(() => findMany.mockReset());
  it("세 개 이상의 의미 있는 공개 SHORT가 있으면 색인을 허용한다", async () => {
    findMany.mockResolvedValue([{ content: "가".repeat(300) }, {content: "나".repeat(300)}, {content: "다".repeat(301)}]);
    expect((await generateMetadata()).robots).toMatchObject({ index: true });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ published: true, type: "SHORT" }),
      select: { content: true },
    }));
  });

  it("세 개 미만이면 기존 noindex 기준을 유지한다", async () => {
    findMany.mockResolvedValue([{ content: "가".repeat(300) }, { content: "나".repeat(300) }, { content: "짧음" }]);
    expect((await generateMetadata()).robots).toMatchObject({ index: false });
  });

  it("캐시는 CMS 변경 태그의 무효화를 받는다", () => {
    expect(cacheConfig).toHaveBeenCalledWith(["short-indexability-v1"], {
      revalidate: 3600, tags: ["posts", "short-posts"],
    });
  });
});
