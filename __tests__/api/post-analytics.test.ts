import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({ getFirestorePublishedAnalyticsPosts: vi.fn() }));
vi.mock("@/lib/firebase/firestore-analytics", () => ({ getFirestoreReadingStatsByPost: vi.fn() }));
vi.mock("@/lib/analytics/post-view-stats", () => ({ getDistinctPostViewCounts: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));

import { GET } from "@/app/api/posts/analytics/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getDistinctPostViewCounts } from "@/lib/analytics/post-view-stats";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreReadingStatsByPost } from "@/lib/firebase/firestore-analytics";
import { getFirestorePublishedAnalyticsPosts } from "@/lib/firebase/firestore-content";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetDistinctPostViewCounts = vi.mocked(getDistinctPostViewCounts);
const mockGetFirestoreReadingStatsByPost = vi.mocked(getFirestoreReadingStatsByPost);
const mockGetFirestorePublishedAnalyticsPosts = vi.mocked(getFirestorePublishedAnalyticsPosts);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

function request(query: string) {
  return new NextRequest(`http://localhost:3000/api/posts/analytics?${query}`);
}

describe("Firestore 기반 게시글 analytics", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetFirestorePublishedAnalyticsPosts.mockResolvedValue([
      {
        id: "post-1",
        title: "Long post",
        slug: "long-post",
        createdAt: new Date("2026-08-01T12:00:00.000Z"),
        tags: [{ name: "React" }],
      },
    ]);
    mockGetDistinctPostViewCounts.mockResolvedValue([{ postId: "post-1", count: 4 }]);
    mockGetFirestoreReadingStatsByPost.mockResolvedValue(new Map([[
      "post-1",
      { sessions: 2, completed: 1, averageDepth: 75 },
    ]]));
  });

  it("category, views, count, reading 통계를 Firestore에서 계산한다", async () => {
    const category = await GET(request("startDate=2026-08-01&endDate=2026-08-01&type=LONG&statType=category"));
    await expect(category.json()).resolves.toEqual([{ tag: "React", count: 1 }]);

    const views = await GET(request("startDate=2026-08-01&endDate=2026-08-20&type=LONG&statType=views"));
    await expect(views.json()).resolves.toEqual([{ title: "Long post", slug: "long-post", views: 4 }]);

    const count = await GET(request("startDate=2026-08-01&endDate=2026-08-01&type=LONG&statType=count"));
    await expect(count.json()).resolves.toEqual([{ date: "2026-08-01", count: 1 }]);

    const reading = await GET(request("startDate=2026-08-01&endDate=2026-08-20&type=LONG&statType=reading"));
    await expect(reading.json()).resolves.toEqual([
      { title: "Long post", slug: "long-post", sessions: 2, avgDepth: 75, completionRate: 50 },
    ]);
    expect(mockGetFirestorePublishedAnalyticsPosts).toHaveBeenCalled();
    expect(mockGetDistinctPostViewCounts).toHaveBeenCalledWith(["post-1"], {
      gte: new Date("2026-08-01T00:00:00.000Z"),
      lt: new Date("2026-08-21T00:00:00.000Z"),
    });
    expect(mockGetFirestoreReadingStatsByPost).toHaveBeenCalledWith(firestore, ["post-1"], {
      gte: new Date("2026-08-01T00:00:00.000Z"),
      lt: new Date("2026-08-21T00:00:00.000Z"),
    });
  });

  it("관리자가 아니면 통계 조회를 차단한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "member-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(false);
    const response = await GET(request("startDate=2026-08-01&endDate=2026-08-01&statType=views"));
    expect(response.status).toBe(403);
    expect(mockGetFirestorePublishedAnalyticsPosts).not.toHaveBeenCalled();
  });

  it("날짜와 글 유형을 검증한다", async () => {
    expect((await GET(request("startDate=2026/08/01&endDate=2026-08-01&type=all&statType=views"))).status).toBe(400);
    expect((await GET(request("startDate=2026-08-01&endDate=2026-08-01&type=UNKNOWN&statType=views"))).status).toBe(400);
  });
});
