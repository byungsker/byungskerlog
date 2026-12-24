import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: vi.fn(),
  isFirestoreContentBackendEnabled: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestoreFeedPosts: vi.fn(),
}));

import { GET } from "@/app/feed.xml/route";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreFeedPosts } from "@/lib/firebase/firestore-content";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestoreFeedPosts = vi.mocked(getFirestoreFeedPosts);

describe("공개 RSS URL 정책", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestoreFeedPosts.mockReset();
  });

  it("LONG과 SHORT를 각 대표 경로로 내보내고 중복 slug를 조회에서 제외한다", async () => {
    const createdAt = new Date("2026-08-03T00:00:00.000Z");
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreFeedPosts.mockResolvedValue([
      { slug: "long-post", title: "Long", excerpt: null, createdAt, type: "LONG", tags: [] },
      { slug: "short-post", title: "Short", excerpt: null, createdAt, type: "SHORT", tags: [] },
    ]);

    const response = await GET();
    const xml = await response.text();

    expect(xml).toContain("https://blog.byungsker.com/posts/long-post");
    expect(xml).toContain("https://blog.byungsker.com/short/short-post");
    expect(xml).not.toContain("byungskerlog.vercel.app");
    expect(mockGetFirestoreFeedPosts).toHaveBeenCalledWith(firestore);
  });

  it("Firestore content backend가 활성화되면 Firestore 글로 RSS를 만든다", async () => {
    const createdAt = new Date("2026-08-03T00:00:00.000Z");
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreFeedPosts.mockResolvedValue([
      {
        slug: "firestore-post",
        title: "Firestore 게시물",
        excerpt: "Firestore 요약",
        createdAt,
        type: "LONG",
        tags: ["Firebase"],
      },
    ]);

    const response = await GET();
    const xml = await response.text();

    expect(response.status).toBe(200);
    expect(xml).toContain("https://blog.byungsker.com/posts/firestore-post");
    expect(xml).toContain("<category>Firebase</category>");
    expect(mockGetFirestoreFeedPosts).toHaveBeenCalledWith(firestore);
    expect(mockPrisma.post.findMany).not.toHaveBeenCalled();
  });
});
