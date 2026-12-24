import { Providers } from "@/app/providers";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/post-data", () => ({
  getPost: vi.fn(),
  getPublishedPostRedirectTarget: vi.fn(),
  getSeriesPosts: vi.fn(),
  getPrevNextPosts: vi.fn(),
  getRelatedPosts: vi.fn(),
  getShortPostsNav: vi.fn(),
}));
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
import {
  getPost,
  getPublishedPostRedirectTarget,
  getSeriesPosts,
  getPrevNextPosts,
  getRelatedPosts,
  getShortPostsNav,
} from "@/lib/post-data";

const mockGetPost = vi.mocked(getPost);
const mockGetPublishedPostRedirectTarget = vi.mocked(getPublishedPostRedirectTarget);
const mockGetSeriesPosts = vi.mocked(getSeriesPosts);
const mockGetPrevNextPosts = vi.mocked(getPrevNextPosts);
const mockGetRelatedPosts = vi.mocked(getRelatedPosts);
const mockGetShortPostsNav = vi.mocked(getShortPostsNav);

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

describe("짧은 글 Firestore 공개 조회", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetPost.mockResolvedValue(post as never);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "SHORT" });
    mockGetSeriesPosts.mockResolvedValue([]);
    mockGetPrevNextPosts.mockResolvedValue({ prevPost: null, nextPost: null });
    mockGetRelatedPosts.mockResolvedValue([]);
    mockGetShortPostsNav.mockResolvedValue({ prevShortPost: null, nextShortPost: null });
  });

  it("페이지와 상세 loader가 게시글 본문 및 내비를 SSR한다", async () => {
    const entry = await ShortPostPage({ params: Promise.resolve({ slug: post.slug }) });
    expect(entry.type).toBe(PostDetailLoader);
    const detail = await PostDetailLoader(entry.props);

    expect(mockGetPost).toHaveBeenCalledWith(post.slug);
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
  });

  it("alias는 상세 조회 전에 정식 주소로 리디렉션한다", async () => {
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "SHORT" });

    await expect(ShortPostPage({ params: Promise.resolve({ slug: "old-alias" }) })).rejects.toThrow(
      `redirect:/short/${post.slug}`
    );
    expect(mockGetPost).not.toHaveBeenCalled();
  });

  it("alias metadata는 정식 SHORT canonical을 반환한다", async () => {
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug: post.slug, type: "SHORT" });

    const metadata = await generateMetadata({ params: Promise.resolve({ slug: "old-alias" }) });

    expect(metadata.alternates?.canonical).toBe(`https://blog.byungsker.com/short/${post.slug}`);
    expect(metadata.robots).toEqual({ index: false, follow: true });
    expect(mockGetPost).not.toHaveBeenCalled();
  });

  it("없는 글은 상세 loader로 넘기지 않는다", async () => {
    mockGetPost.mockResolvedValue(null);
    mockGetPublishedPostRedirectTarget.mockResolvedValue(null);

    await expect(ShortPostPage({ params: Promise.resolve({ slug: "missing" }) })).rejects.toThrow("not-found");
  });

  it("LONG 글은 짧은 글 화면에서 거부한다", async () => {
    mockGetPost.mockResolvedValue({ ...post, type: "LONG" } as never);

    await expect(ShortPostPage({ params: Promise.resolve({ slug: post.slug }) })).rejects.toThrow("not-found");
  });

  it("게시글을 미리 받지 않는 기존 loader 호출은 정상적으로 조회한다", async () => {
    const detail = await PostDetailLoader({ slug: post.slug });

    expect(mockGetPost).toHaveBeenCalledWith(post.slug);
    expect(detail.props.post.slug).toBe(post.slug);
    expect(detail.props.isFromShort).toBe(false);
  });
});
