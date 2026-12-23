import { Providers } from "@/app/providers";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/posts/long-example",
  notFound: () => {
    throw new Error("not-found");
  },
  permanentRedirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

import PostPage, { generateMetadata } from "@/app/posts/[slug]/page";
import { PostDetailLoader } from "@/components/post/PostDetailLoader";

const post = {
  id: "long-id",
  slug: "long-example",
  subSlug: "old-alias",
  type: "LONG",
  published: true,
  title: "긴 글",
  content: "본문입니다.",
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
    const where = args.where;
    const slug = typeof where.slug === "string" ? where.slug : where.OR?.[0]?.slug;
    if (!value || !slug || !value.published || (where.type && value.type !== where.type)) return null;
    if (where.OR ? ![value.slug, value.subSlug].includes(slug) : value.slug !== slug) return null;
    if (args.include) return value;
    return { slug: value.slug, type: value.type };
  });
  mockPrisma.post.findMany.mockResolvedValue([]);
}
const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const lookupReads = () =>
  mockPrisma.post.findFirst.mock.calls.filter(([args]) => args?.where?.OR || typeof args?.where?.slug === "string");

async function loadPage(slug: string) {
  const entry = await PostPage(params(slug));
  expect(entry.type).toBe(PostDetailLoader);
  return PostDetailLoader(entry.props);
}

describe("긴 글의 정식 URL 조회 최적화", () => {
  beforeEach(() => {
    resetPrismaMocks();
    arrangePost();
  });

  it("정식 URL에서 조회 1회로 상세 SSR 제목과 본문 및 내비를 유지한다", async () => {
    const detail = await loadPage(post.slug);
    expect(lookupReads()).toHaveLength(1);
    expect(lookupReads()[0][0].where).toEqual({ slug: post.slug, type: "LONG", published: true });
    expect(lookupReads()[0][0].include).toBeDefined();
    const html = renderToString(<Providers>{detail}</Providers>);
    expect(html).toContain(post.title);
    expect(html).toContain(post.content);
    expect(detail.props).toMatchObject({
      isFromShort: false,
      seriesPosts: [],
      relatedPosts: [],
      prevPost: null,
      nextPost: null,
      prevShortPost: null,
      nextShortPost: null,
    });
    expect(mockPrisma.post.findFirst).toHaveBeenCalledTimes(3); // full lookup + navigation pair
  });

  it("한글 정식 URL도 디코딩하여 한 번만 조회한다", async () => {
    arrangePost({ ...post, slug: "한글-제목" });
    const detail = await loadPage(encodeURIComponent("한글-제목"));
    expect(lookupReads()).toHaveLength(1);
    expect(detail.props.post.slug).toBe("한글-제목");
  });

  it("기존 alias는 전체 레코드를 로드하지 않고 정식 LONG 주소로 이동한다", async () => {
    await expect(PostPage(params("old-alias"))).rejects.toThrow("redirect:/posts/long-example");
    expect(lookupReads()).toHaveLength(2);
    expect(lookupReads()[1][0].select).toEqual({ slug: true, type: true });
    expect(lookupReads()[1][0].include).toBeUndefined();
  });

  it.each(["long-example", "old-alias"])("SHORT 요청 %s는 본문 없이 정식 SHORT 주소로 이동한다", async (slug) => {
    arrangePost({ ...post, type: "SHORT" });
    await expect(PostPage(params(slug))).rejects.toThrow("redirect:/short/long-example");
    expect(lookupReads()).toHaveLength(2);
    expect(lookupReads()[0][0].where.type).toBe("LONG");
    expect(lookupReads()[1][0].select).toEqual({ slug: true, type: true });
  });

  it.each([null, { ...post, published: false }])("누락·비공개 글은 상세 로더 없이 404를 반환한다", async (value) => {
    arrangePost(value);
    await expect(loadPage(post.slug)).rejects.toThrow("not-found");
    expect(lookupReads()).toHaveLength(2);
    expect(lookupReads().every(([args]) => args.where.published)).toBe(true);
    expect(lookupReads()[1][0].select).toEqual({ slug: true, type: true });
  });

  it("정식 조회 직후 공개된 글은 fallback 로더로 정상 SSR한다", async () => {
    mockPrisma.post.findFirst.mockResolvedValueOnce(null);
    const detail = await loadPage(post.slug);
    expect(detail.props.post.slug).toBe(post.slug);
    expect(lookupReads()).toHaveLength(3);
  });

  it("curated alias는 DB 조회 없이 리디렉션한다", async () => {
    await expect(PostPage(params(encodeURIComponent("웹앱에서-스플래시-스크린-만들기")))).rejects.toThrow(
      "redirect:/posts/web-app-splash-screen"
    );
    expect(mockPrisma.post.findFirst).not.toHaveBeenCalled();
  });

  it("별칭 메타데이터도 가벼운 조회로 canonical과 noindex를 유지한다", async () => {
    const metadata = await generateMetadata(params("old-alias"));
    expect(metadata.alternates?.canonical).toBe("https://blog.byungsker.com/posts/long-example");
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(lookupReads()).toHaveLength(2);
    expect(lookupReads()[1][0].select).toEqual({ slug: true, type: true });
  });

  it("메타데이터의 canonical과 제목, 조회를 유지한다", async () => {
    const metadata = await generateMetadata(params(post.slug));
    expect(metadata.alternates?.canonical).toBe("https://blog.byungsker.com/posts/long-example");
    expect(metadata.title).toContain(post.title);
    expect(lookupReads()).toHaveLength(1);
  });
});
