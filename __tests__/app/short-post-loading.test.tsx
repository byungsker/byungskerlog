import { Providers } from "@/app/providers";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/short/short-example",
  notFound: () => {
    throw new Error("not-found");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import ShortPostPage, { generateMetadata } from "@/app/short/[slug]/page";
import { PostDetailLoader } from "@/components/post/PostDetailLoader";

const post = {
  id: "short-id",
  slug: "short-example",
  subSlug: null,
  type: "SHORT",
  published: true,
  title: "짧은 글",
  content: "본문",
  excerpt: "요약",
  thumbnail: null,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
  seriesId: null,
  series: null,
  tags: [],
  linkedShortPost: null,
  linkedLongPost: null,
};

function arrangePost(value: typeof post | null = post) {
  mockPrisma.post.findFirst.mockImplementation(async (args) => {
    if (args.include) return value;
    if (args.where.OR) return value && { slug: value.slug, type: value.type };
    return null;
  });
  mockPrisma.post.findMany.mockResolvedValue([]);
}

const fullPostReads = () => mockPrisma.post.findFirst.mock.calls.filter(([args]) => args?.include);

describe("짧은 글 라우트의 상세 데이터 재사용", () => {
  beforeEach(() => {
    resetPrismaMocks();
    arrangePost();
  });

  it("페이지 진입부터 상세 로더까지 게시글 전체 조회는 한 번만 수행한다", async () => {
    const entry = await ShortPostPage({ params: Promise.resolve({ slug: post.slug }) });
    expect(entry.type).toBe(PostDetailLoader);
    const detail = await PostDetailLoader(entry.props);
    expect(fullPostReads()).toHaveLength(1);
    expect(renderToString(<Providers>{detail}</Providers>)).toContain(post.content);
    expect(detail.props.post).toMatchObject({ title: post.title, content: post.content, slug: post.slug });
    expect(detail.props).toMatchObject({
      isFromShort: true,
      seriesPosts: [],
      relatedPosts: [],
      prevPost: null,
      nextPost: null,
      prevShortPost: null,
      nextShortPost: null,
    });
    expect(fullPostReads()[0][0].where.published).toBe(true);
  });

  it("별칭은 상세 조회 전에 정식 주소로 리디렉션한다", async () => {
    await expect(ShortPostPage({ params: Promise.resolve({ slug: "old-alias" }) })).rejects.toThrow(
      `redirect:/short/${post.slug}`
    );
    expect(fullPostReads()).toHaveLength(0);
  });

  it("별칭 메타데이터도 본문 없이 정식 SHORT canonical을 반환한다", async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ slug: "old-alias" }) });
    expect(metadata.alternates?.canonical).toBe(`https://blog.byungsker.com/short/${post.slug}`);
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(fullPostReads()).toHaveLength(0);
  });

  it("없는 글 또는 비공개 글은 상세 로더로 넘기지 않는다", async () => {
    arrangePost(null);
    await expect(ShortPostPage({ params: Promise.resolve({ slug: "missing" }) })).rejects.toThrow("not-found");
    expect(fullPostReads()).toHaveLength(1);
    expect(fullPostReads()[0][0].where.published).toBe(true);
  });

  it("LONG 글은 짧은 글 화면에서 거부한다", async () => {
    arrangePost({ ...post, type: "LONG" });
    await expect(ShortPostPage({ params: Promise.resolve({ slug: post.slug }) })).rejects.toThrow("not-found");
    expect(fullPostReads()).toHaveLength(1);
  });

  it("게시글을 미리 받지 않는 기존 로더 호출은 정상적으로 조회한다", async () => {
    const detail = await PostDetailLoader({ slug: post.slug });
    expect(fullPostReads()).toHaveLength(1);
    expect(detail.props.post.slug).toBe(post.slug);
    expect(detail.props.isFromShort).toBe(false);
  });
});
