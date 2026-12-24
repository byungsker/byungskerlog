import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockPrisma = vi.hoisted(() => ({
  post: { findFirst: vi.fn() },
}));
const mockGetDistinctPostViewWindowStats = vi.hoisted(() => vi.fn());
const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreContentBackendEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestorePublishedPostIdBySlug = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreContentBackendEnabled: mockIsFirestoreContentBackendEnabled,
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestorePublishedPostIdBySlug: mockGetFirestorePublishedPostIdBySlug,
}));
vi.mock("@/lib/analytics/post-view-stats", () => ({
  getDistinctPostViewWindowStats: mockGetDistinctPostViewWindowStats,
}));

import { GET } from "@/app/api/posts-by-slug/[slug]/stats/route";

describe("GET /api/posts-by-slug/[slug]/stats", () => {
  beforeEach(() => {
    mockPrisma.post.findFirst.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestorePublishedPostIdBySlug.mockReset();
    mockGetDistinctPostViewWindowStats.mockReset();
  });

  it("공개되지 않은 글의 통계 조회를 차단한다", async () => {
    mockPrisma.post.findFirst.mockResolvedValue(null);

    const response = await GET(new NextRequest("http://localhost/api/posts-by-slug/draft-post/stats"), {
      params: Promise.resolve({ slug: "draft-post" }),
    });

    expect(response.status).toBe(404);
    expect(mockPrisma.post.findFirst).toHaveBeenCalledWith({
      where: { slug: "draft-post", published: true },
      select: { id: true },
    });
    expect(mockGetDistinctPostViewWindowStats).not.toHaveBeenCalled();
  });

  it("Firestore가 활성화되면 게시글 ID도 Firestore에서 조회한다", async () => {
    const firestore = {};
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePublishedPostIdBySlug.mockResolvedValue("post-1");
    mockGetDistinctPostViewWindowStats.mockResolvedValue({
      totalViews: 12,
      dailyViews: 2,
      weeklyViews: 4,
      monthlyViews: 8,
    });

    const response = await GET(new NextRequest("http://localhost/api/posts-by-slug/post-1/stats"), {
      params: Promise.resolve({ slug: "post-1" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual({ total: 12, daily: 2, weekly: 4, monthly: 8 });
    expect(mockGetFirestorePublishedPostIdBySlug).toHaveBeenCalledWith(firestore, "post-1");
    expect(mockPrisma.post.findFirst).not.toHaveBeenCalled();
  });
});
