import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreAnalyticsEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestorePostViewerPage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", async () => {
  const { mockPrisma } = await import("../mocks/prisma");
  return { prisma: mockPrisma };
});
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreAnalyticsEnabled: mockIsFirestoreAnalyticsEnabled,
}));
vi.mock("@/lib/firebase/firestore-analytics", () => ({
  getFirestorePostViewerPage: mockGetFirestorePostViewerPage,
}));

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(),
  isAuthorizedAdmin: vi.fn(),
}));

import { GET } from "@/app/api/posts/[id]/viewers/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);

function createRequest(path: string): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

describe("관리자 게시글 조회 기록 GET /api/posts/[id]/viewers", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockIsAuthorizedAdmin.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreAnalyticsEnabled.mockReset().mockReturnValue(false);
    mockGetFirestorePostViewerPage.mockReset();
    mockGetAdminFirestore.mockReturnValue({});
  });

  it("비로그인 사용자는 조회 IP를 볼 수 없다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const response = await GET(createRequest("/api/posts/post-1/viewers"), {
      params: Promise.resolve({ id: "post-1" }),
    });

    expect(response.status).toBe(401);
    expect(mockPrisma.post.findUnique).not.toHaveBeenCalled();
  });

  it("관리자가 아니면 조회 IP를 볼 수 없다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(false);

    const response = await GET(createRequest("/api/posts/post-1/viewers"), {
      params: Promise.resolve({ id: "post-1" }),
    });

    expect(response.status).toBe(403);
    expect(mockPrisma.post.findUnique).not.toHaveBeenCalled();
  });

  it("관리자에게 조회 기록별 IP, visitorId, user-agent 원문을 반환한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetFirestorePostViewerPage.mockResolvedValue({
      post: { id: "post-1", title: "테스트 포스트" },
      summary: {
        uniqueVisitorCount: 3,
        uniqueIpCount: 2,
        viewRecords: 5,
        viewRecordsWithIp: 4,
        viewRecordsWithoutIp: 1,
      },
      records: [
        {
          ipAddress: "203.0.113.7",
          visitorId: "visitor-1",
          userAgent: "Mozilla/5.0 (Test Browser)",
          viewedAt: new Date("2026-08-26T01:00:00.000Z"),
        },
        {
          ipAddress: null,
          visitorId: "visitor-2",
          userAgent: "unknown",
          viewedAt: new Date("2026-08-26T00:00:00.000Z"),
        },
      ],
      pagination: { page: 1, limit: 50, total: 5, totalPages: 1 },
    });

    const response = await GET(createRequest("/api/posts/post-1/viewers?page=1&limit=50"), {
      params: Promise.resolve({ id: "post-1" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.summary).toEqual({
      uniqueVisitorCount: 3,
      uniqueIpCount: 2,
      viewRecords: 5,
      viewRecordsWithIp: 4,
      viewRecordsWithoutIp: 1,
    });
    expect(data.records).toEqual([
      {
        ipAddress: "203.0.113.7",
        visitorId: "visitor-1",
        userAgent: "Mozilla/5.0 (Test Browser)",
        viewedAt: "2026-08-26T01:00:00.000Z",
      },
      {
        ipAddress: null,
        visitorId: "visitor-2",
        userAgent: "unknown",
        viewedAt: "2026-08-26T00:00:00.000Z",
      },
    ]);
    expect(data.records[0]).toMatchObject({ visitorId: "visitor-1", userAgent: "Mozilla/5.0 (Test Browser)" });
    expect(data.pagination).toMatchObject({ page: 1, limit: 50, total: 5, totalPages: 1 });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("범위를 벗어난 페이지는 마지막 페이지로 보정하고 limit을 제한한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetFirestorePostViewerPage.mockResolvedValue({
      post: { id: "post-1", title: "테스트 포스트" },
      summary: {
        uniqueVisitorCount: 5,
        uniqueIpCount: 4,
        viewRecords: 5,
        viewRecordsWithIp: 5,
        viewRecordsWithoutIp: 0,
      },
      records: [],
      pagination: { page: 1, limit: 100, total: 5, totalPages: 1 },
    });

    const response = await GET(createRequest("/api/posts/post-1/viewers?page=999&limit=9999"), {
      params: Promise.resolve({ id: "post-1" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.pagination).toMatchObject({ page: 1, limit: 100, total: 5, totalPages: 1 });
    expect(mockGetFirestorePostViewerPage).toHaveBeenCalledWith({}, "post-1", { page: 999, limit: 100 });
  });

  it("Firestore analytics가 활성화되면 상세 조회 기록을 Firestore에서 반환한다", async () => {
    const firestore = {};
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockIsFirestoreAnalyticsEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePostViewerPage.mockResolvedValue({
      post: { id: "post-1", title: "테스트 포스트" },
      summary: {
        uniqueVisitorCount: 3,
        uniqueIpCount: 2,
        viewRecords: 5,
        viewRecordsWithIp: 4,
        viewRecordsWithoutIp: 1,
      },
      records: [
        {
          ipAddress: "203.0.113.7",
          visitorId: "visitor-1",
          userAgent: "Mozilla/5.0 (Test Browser)",
          viewedAt: new Date("2026-08-26T01:00:00.000Z"),
        },
      ],
      pagination: { page: 2, limit: 25, total: 30, totalPages: 2 },
    });

    const response = await GET(createRequest("/api/posts/post-1/viewers?page=2&limit=25"), {
      params: Promise.resolve({ id: "post-1" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.post).toEqual({ id: "post-1", title: "테스트 포스트" });
    expect(data.summary.uniqueVisitorCount).toBe(3);
    expect(data.records[0].viewedAt).toBe("2026-08-26T01:00:00.000Z");
    expect(mockGetFirestorePostViewerPage).toHaveBeenCalledWith(firestore, "post-1", { page: 2, limit: 25 });
    expect(mockPrisma.post.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });
});
