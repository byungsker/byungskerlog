import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: vi.fn(),
  isFirestoreContentBackendEnabled: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestoreSitemapData: vi.fn(),
}));

import sitemap from "@/app/sitemap";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreSitemapData } from "@/lib/firebase/firestore-content";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestoreSitemapData = vi.mocked(getFirestoreSitemapData);

describe("sitemap 공개 콘텐츠 정책", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestoreSitemapData.mockReset();
  });

  it("중복·thin 포스트와 내용이 부족한 모음 페이지를 제외한다", async () => {
    const updatedAt = new Date("2026-08-03T00:00:00.000Z");
    mockPrisma.post.findMany
      .mockResolvedValueOnce([
        { slug: "웹앱에서-스플래시-스크린-만들기", content: "가".repeat(2_000), updatedAt },
        { slug: "web-app-splash-screen", content: "가".repeat(2_000), updatedAt },
        { slug: "thin-long", content: "가".repeat(999), updatedAt },
      ])
      .mockResolvedValueOnce([
        { slug: "valuable-short", content: "가".repeat(300), updatedAt },
        { slug: "thin-short", content: "가".repeat(299), updatedAt },
      ]);
    mockPrisma.series.findMany.mockResolvedValue([
      {
        slug: "full-series",
        updatedAt,
        posts: [
          { type: "LONG", content: "가".repeat(1_000) },
          { type: "LONG", content: "가".repeat(1_000) },
        ],
      },
      {
        slug: "thin-series",
        updatedAt,
        posts: [
          { type: "LONG", content: "가".repeat(999) },
          { type: "LONG", content: "가".repeat(999) },
        ],
      },
    ]);
    mockPrisma.tag.findMany.mockResolvedValue([
      {
        name: "full-tag",
        updatedAt,
        posts: [
          { type: "SHORT", content: "가".repeat(300) },
          { type: "SHORT", content: "가".repeat(300) },
          { type: "SHORT", content: "가".repeat(300) },
        ],
      },
      {
        name: "thin-tag",
        updatedAt,
        posts: [
          { type: "SHORT", content: "가".repeat(299) },
          { type: "SHORT", content: "가".repeat(299) },
          { type: "SHORT", content: "가".repeat(299) },
        ],
      },
    ]);

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://blog.byungsker.com/posts/web-app-splash-screen");
    expect(urls).toContain("https://blog.byungsker.com/short/valuable-short");
    expect(urls).toContain("https://blog.byungsker.com/series/full-series");
    expect(urls).toContain("https://blog.byungsker.com/tags/full-tag");
    expect(urls).not.toContain("https://blog.byungsker.com/posts/웹앱에서-스플래시-스크린-만들기");
    expect(urls).not.toContain("https://blog.byungsker.com/posts/thin-long");
    expect(urls).not.toContain("https://blog.byungsker.com/short/thin-short");
    expect(urls).not.toContain("https://blog.byungsker.com/short-posts");
    expect(urls).not.toContain("https://blog.byungsker.com/series/thin-series");
    expect(urls).not.toContain("https://blog.byungsker.com/tags/thin-tag");

    expect(mockPrisma.post.findMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ slug: { notIn: ["웹앱에서-스플래시-스크린-만들기"] } }),
      })
    );
  });

  it("Firestore content backend가 활성화되면 공개·indexable 콘텐츠만 sitemap에 넣는다", async () => {
    const updatedAt = new Date("2026-08-03T00:00:00.000Z");
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    const longContent = "가".repeat(1_000);
    const shortContent = "가".repeat(300);
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreSitemapData.mockResolvedValue({
      posts: [
        {
          slug: "long-one",
          content: longContent,
          updatedAt,
          type: "LONG",
          seriesId: "full-series-id",
          tagIds: ["full-tag-id"],
        },
        {
          slug: "long-two",
          content: longContent,
          updatedAt,
          type: "LONG",
          seriesId: "full-series-id",
          tagIds: ["full-tag-id"],
        },
        {
          slug: "valuable-short-one",
          content: shortContent,
          updatedAt,
          type: "SHORT",
          seriesId: "full-series-id",
          tagIds: ["full-tag-id"],
        },
        {
          slug: "valuable-short-two",
          content: shortContent,
          updatedAt,
          type: "SHORT",
          seriesId: null,
          tagIds: ["full-tag-id"],
        },
        {
          slug: "valuable-short-three",
          content: shortContent,
          updatedAt,
          type: "SHORT",
          seriesId: null,
          tagIds: ["full-tag-id"],
        },
        {
          slug: "thin-short",
          content: "가".repeat(299),
          updatedAt,
          type: "SHORT",
          seriesId: "thin-series-id",
          tagIds: ["thin-tag-id"],
        },
        {
          slug: "웹앱에서-스플래시-스크린-만들기",
          content: longContent,
          updatedAt,
          type: "LONG",
          seriesId: null,
          tagIds: [],
        },
      ],
      series: [
        { id: "full-series-id", slug: "full-series", updatedAt },
        { id: "thin-series-id", slug: "thin-series", updatedAt },
      ],
      tags: [
        { id: "full-tag-id", name: "full-tag", updatedAt },
        { id: "thin-tag-id", name: "thin-tag", updatedAt },
      ],
    });

    const urls = (await sitemap()).map((entry) => entry.url);

    expect(urls).toContain("https://blog.byungsker.com/posts/long-one");
    expect(urls).toContain("https://blog.byungsker.com/short/valuable-short-one");
    expect(urls).toContain("https://blog.byungsker.com/short-posts");
    expect(urls).toContain("https://blog.byungsker.com/series/full-series");
    expect(urls).toContain("https://blog.byungsker.com/tags/full-tag");
    expect(urls).not.toContain("https://blog.byungsker.com/short/thin-short");
    expect(urls).not.toContain("https://blog.byungsker.com/series/thin-series");
    expect(urls).not.toContain("https://blog.byungsker.com/tags/thin-tag");
    expect(urls).not.toContain("https://blog.byungsker.com/posts/웹앱에서-스플래시-스크린-만들기");
    expect(mockGetFirestoreSitemapData).toHaveBeenCalledWith(firestore);
    expect(mockPrisma.post.findMany).not.toHaveBeenCalled();
  });
});
