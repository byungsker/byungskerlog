import { Providers } from "@/app/providers";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/post-data", () => ({
  getCanonicalLongPost: vi.fn(),
  getPost: vi.fn(),
  getPublishedPostRedirectTarget: vi.fn(),
  getSeriesPosts: vi.fn(),
  getPrevNextPosts: vi.fn(),
  getRelatedPosts: vi.fn(),
  getShortPostsNav: vi.fn(),
}));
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
import {
  getCanonicalLongPost,
  getPost,
  getPublishedPostRedirectTarget,
  getSeriesPosts,
  getPrevNextPosts,
  getRelatedPosts,
  getShortPostsNav,
} from "@/lib/post-data";

const mockGetCanonicalLongPost = vi.mocked(getCanonicalLongPost);
const mockGetPost = vi.mocked(getPost);
const mockGetPublishedPostRedirectTarget = vi.mocked(getPublishedPostRedirectTarget);
const mockGetSeriesPosts = vi.mocked(getSeriesPosts);
const mockGetPrevNextPosts = vi.mocked(getPrevNextPosts);
const mockGetRelatedPosts = vi.mocked(getRelatedPosts);
const mockGetShortPostsNav = vi.mocked(getShortPostsNav);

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

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

async function loadPage(slug: string) {
  const entry = await PostPage(params(slug));
  expect(entry.type).toBe(PostDetailLoader);
  return PostDetailLoader(entry.props);
}

describe("긴 글 Firestore 공개 조회", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetCanonicalLongPost.mockResolvedValue(post as never);
    mockGetPost.mockResolvedValue(post as never);
    mockGetPublishedPostRedirectTarget.mockResolvedValue(null);
    mockGetSeriesPosts.mockResolvedValue([]);
    mockGetPrevNextPosts.mockResolvedValue({ prevPost: null, nextPost: null });
    mockGetRelatedPosts.mockResolvedValue([]);
    mockGetShortPostsNav.mockResolvedValue({ prevShortPost: null, nextShortPost: null });
  });

  it("정식 URL에서 상세 SSR 제목과 본문 및 내비를 유지한다", async () => {
    const detail = await loadPage(post.slug);
    const html = renderToString(<Providers>{detail}</Providers>);

    expect(mockGetCanonicalLongPost).toHaveBeenCalledWith(post.slug);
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
  });

  it("한글 정식 URL을 디코딩해 Firestore 조회에 전달한다", async () => {
    mockGetCanonicalLongPost.mockResolvedValue({ ...post, slug: "한글-제목" } as never);
    const detail = await loadPage(encodeURIComponent("한글-제목"));

    expect(mockGetCanonicalLongPost).toHaveBeenCalledWith("한글-제목");
    expect(detail.props.post.slug).toBe("한글-제목");
  });

  it("기존 alias는 정식 LONG 주소로 이동한다", async () => {
    mockGetCanonicalLongPost.mockResolvedValue(null);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "LONG" });

    await expect(PostPage(params("old-alias"))).rejects.toThrow("redirect:/posts/long-example");
  });

  it.each(["long-example", "old-alias"])("SHORT 게시글 %s는 정식 SHORT 주소로 이동한다", async (slug) => {
    mockGetCanonicalLongPost.mockResolvedValue(null);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: "short-example", type: "SHORT" });

    await expect(PostPage(params(slug))).rejects.toThrow("redirect:/short/short-example");
  });

  it("누락·비공개 글은 상세 로더 없이 404를 반환한다", async () => {
    mockGetCanonicalLongPost.mockResolvedValue(null);

    await expect(loadPage(post.slug)).rejects.toThrow("not-found");
    expect(mockGetSeriesPosts).not.toHaveBeenCalled();
  });

  it("정식 조회 직후 공개된 글은 fallback 로더로 SSR한다", async () => {
    mockGetCanonicalLongPost.mockResolvedValue(null);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "LONG" });

    const detail = await loadPage(post.slug);

    expect(mockGetPost).toHaveBeenCalledWith(post.slug);
    expect(detail.props.post.slug).toBe(post.slug);
  });

  it("curated alias는 DB 조회 없이 리디렉션한다", async () => {
    await expect(PostPage(params(encodeURIComponent("웹앱에서-스플래시-스크린-만들기")))).rejects.toThrow(
      "redirect:/posts/web-app-splash-screen"
    );
    expect(mockGetCanonicalLongPost).not.toHaveBeenCalled();
  });

  it("별칭 metadata는 canonical과 noindex를 유지한다", async () => {
    mockGetCanonicalLongPost.mockResolvedValue(null);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "LONG" });

    const metadata = await generateMetadata(params("old-alias"));

    expect(metadata.alternates?.canonical).toBe("https://blog.byungsker.com/posts/long-example");
    expect(metadata.robots).toEqual({ index: false, follow: true });
  });

  it("정식 metadata는 canonical과 제목을 유지한다", async () => {
    const metadata = await generateMetadata(params(post.slug));

    expect(metadata.alternates?.canonical).toBe("https://blog.byungsker.com/posts/long-example");
    expect(metadata.title).toContain(post.title);
    expect(mockGetCanonicalLongPost).toHaveBeenCalledWith(post.slug);
  });
});
