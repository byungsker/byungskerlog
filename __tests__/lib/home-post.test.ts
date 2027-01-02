import { describe, expect, it } from "vitest";
import { toHomePost } from "@/lib/home-post";
import type { Post } from "@/lib/types/post";

const post: Post = {
  id: "post-1", slug: "한글-제목", title: "제목", content: "한".repeat(801),
  excerpt: "요약", thumbnail: null, tags: ["React"], type: "LONG",
  createdAt: "2026-12-30T00:00:00Z", series: { id: "s1", name: "시리즈", slug: "series" },
  totalViews: 42, threadsContent: ["internal-only"], subSlug: "legacy",
};

describe("홈 카드 요약", () => {
  it("본문에서 읽기 시간만 계산하고 카드에 필요한 정보만 보존한다", () => {
    expect(toHomePost(post)).toEqual({
      id: post.id, slug: post.slug, title: post.title, excerpt: post.excerpt,
      thumbnail: post.thumbnail, tags: post.tags, type: post.type,
      createdAt: post.createdAt, series: post.series, readingTime: "약 3분",
    });
  });

  it("빈 글의 읽기 시간은 기존 최소 시간을 유지한다", () => {
    expect(toHomePost({ ...post, content: "" }).readingTime).toBe("약 1분");
  });

  it("직렬화된 카드에 원본 본문이나 SNS 데이터가 포함되지 않는다", () => {
    const output = JSON.stringify(toHomePost(post));
    expect(output).not.toContain(post.content);
    expect(output).not.toContain("internal-only");
    expect(output).not.toContain("legacy");
  });
});
