// @vitest-environment node
import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPrisma = vi.hoisted(() => ({
  post: { findFirst: vi.fn() },
}));

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("next/og", () => ({
  ImageResponse: vi.fn((element, options) => ({ element, options })),
}));

import { ImageResponse } from "next/og";
import { GET as longImage } from "@/app/posts/[slug]/opengraph-image/route";
import { GET as shortImage } from "@/app/short/[slug]/opengraph-image/route";
import { generateMetadata as longMetadata } from "@/app/posts/[slug]/page";
import { generateMetadata as shortMetadata } from "@/app/short/[slug]/page";

const cases = [
  { type: "LONG", section: "posts", image: longImage, metadata: longMetadata },
  { type: "SHORT", section: "short", image: shortImage, metadata: shortMetadata },
] as const;
const slug = "공유-카드";
const params = () => ({ params: Promise.resolve({ slug: encodeURIComponent(slug) }) });
const request = new Request("https://blog.byungsker.com");
const origin = "https://blog.byungsker.com";
const thumb = "https://example.com/thumbnail.png";

describe.each(cases)("$type 공유 이미지", ({ type, section, image, metadata }) => {
  beforeEach(() => {
    mockPrisma.post.findFirst.mockReset();
    vi.mocked(ImageResponse).mockClear();
  });

  it("기존 URL은 공개된 해당 유형의 글만 조회하고 정적 PNG를 반환한다", async () => {
    mockPrisma.post.findFirst.mockResolvedValue(null);
    const response = await image(request, params());

    expect(mockPrisma.post.findFirst).toHaveBeenCalledWith({
      where: { published: true, type, OR: [{ slug }, { subSlug: slug }] },
      select: { title: true, thumbnail: true },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(await readFile("public/img-og-logo.png"));
    expect(ImageResponse).not.toHaveBeenCalled();
  });

  it("썸네일이 있으면 기존 크기와 이미지 렌더러를 유지한다", async () => {
    mockPrisma.post.findFirst.mockResolvedValue({ title: "공유 카드", thumbnail: thumb });
    await image(request, params());
    expect(ImageResponse).toHaveBeenCalledWith(expect.anything(), { width: 1200, height: 630 });
  });

  it.each([null, thumb])("썸네일 %s의 OG와 Twitter URL을 동일하게 설정한다", async (thumbnail) => {
    mockPrisma.post.findFirst.mockResolvedValue({
      slug, type, thumbnail, title: "공유 카드", excerpt: "테스트 요약",
      content: "공개 본문", tags: [], createdAt: new Date(), updatedAt: new Date(),
    });
    const result = await metadata(params());
    const url = thumbnail
      ? `${origin}/${section}/${encodeURIComponent(slug)}/opengraph-image`
      : `${origin}/img-og-logo.png`;

    expect(result.openGraph?.images).toEqual([expect.objectContaining({ url, width: 1200, height: 630 })]);
    expect(result.twitter?.images).toEqual([url]);
  });
});
