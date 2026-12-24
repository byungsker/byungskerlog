// @vitest-environment node
import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockImageResponse = vi.hoisted(() => vi.fn((element: unknown, options: unknown) => ({ element, options })));

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({ getFirestorePostOpenGraphData: vi.fn() }));
vi.mock("@/lib/post-data", () => ({
  getCanonicalLongPost: vi.fn(),
  getPost: vi.fn(),
  getPublishedPostRedirectTarget: vi.fn(),
}));
vi.mock("next/og", () => ({ ImageResponse: mockImageResponse }));

import { ImageResponse } from "next/og";
import { GET as longImage } from "@/app/posts/[slug]/opengraph-image/route";
import { GET as shortImage } from "@/app/short/[slug]/opengraph-image/route";
import { generateMetadata as longMetadata } from "@/app/posts/[slug]/page";
import { generateMetadata as shortMetadata } from "@/app/short/[slug]/page";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePostOpenGraphData } from "@/lib/firebase/firestore-content";
import { getCanonicalLongPost, getPost, getPublishedPostRedirectTarget } from "@/lib/post-data";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestorePostOpenGraphData = vi.mocked(getFirestorePostOpenGraphData);
const mockGetCanonicalLongPost = vi.mocked(getCanonicalLongPost);
const mockGetPost = vi.mocked(getPost);
const mockGetPublishedPostRedirectTarget = vi.mocked(getPublishedPostRedirectTarget);

const post = {
  id: "post-1",
  slug: "공유-카드",
  subSlug: null,
  title: "공유 카드",
  content: "공개 본문",
  excerpt: "테스트 요약",
  published: true,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-02"),
  seriesId: null,
  thumbnail: null,
  type: "LONG",
  linkedinUrl: null,
  threadsUrl: null,
  linkedinContent: null,
  threadsContent: [],
  linkedShortPostId: null,
  bookId: null,
  tagIds: [],
  tags: [],
  series: null,
};

const cases = [
  { type: "LONG", section: "posts", image: longImage, metadata: longMetadata },
  { type: "SHORT", section: "short", image: shortImage, metadata: shortMetadata },
] as const;
const slug = "공유-카드";
const params = () => ({ params: Promise.resolve({ slug: encodeURIComponent(slug) }) });
const request = new Request("https://blog.byungsker.com");
const origin = "https://blog.byungsker.com";
const thumb = "https://example.com/thumbnail.png";
const firestore = {} as ReturnType<typeof getAdminFirestore>;

describe.each(cases)("$type 공유 이미지", ({ type, section, image, metadata }) => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePostOpenGraphData.mockResolvedValue(null);
    mockGetCanonicalLongPost.mockResolvedValue(post as never);
    mockGetPost.mockResolvedValue({ ...post, type } as never);
    mockGetPublishedPostRedirectTarget.mockResolvedValue({ slug, type });
  });

  it("Firestore에서 공개된 해당 유형의 글을 조회하고 정적 PNG를 반환한다", async () => {
    const response = await image(request, params());

    expect(mockGetFirestorePostOpenGraphData).toHaveBeenCalledWith(firestore, slug, type);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(await readFile("public/img-og-logo.png"));
    expect(ImageResponse).not.toHaveBeenCalled();
  });

  it("썸네일이 있으면 기존 크기와 이미지 renderer를 유지한다", async () => {
    mockGetFirestorePostOpenGraphData.mockResolvedValue({ title: "공유 카드", thumbnail: thumb });

    await image(request, params());

    expect(ImageResponse).toHaveBeenCalledWith(expect.anything(), { width: 1200, height: 630 });
  });

  it.each([null, thumb])("썸네일 %s의 OG와 Twitter URL을 동일하게 설정한다", async (thumbnail) => {
    mockGetCanonicalLongPost.mockResolvedValue({ ...post, type, thumbnail } as never);
    mockGetPost.mockResolvedValue({ ...post, type, thumbnail } as never);

    const result = await metadata(params());
    const url = thumbnail
      ? `${origin}/${section}/${encodeURIComponent(slug)}/opengraph-image`
      : `${origin}/img-og-logo.png`;

    expect(result.openGraph?.images).toEqual([expect.objectContaining({ url, width: 1200, height: 630 })]);
    expect(result.twitter?.images).toEqual([url]);
  });
});
