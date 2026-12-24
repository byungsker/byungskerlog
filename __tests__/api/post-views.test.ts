import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockPrisma = vi.hoisted(() => ({
  post: { findUnique: vi.fn() },
  postView: { create: vi.fn() },
}));

const { mockRevalidatePostListCaches } = vi.hoisted(() => ({
  mockRevalidatePostListCaches: vi.fn(),
}));

const { mockCheckRequestRateLimit } = vi.hoisted(() => ({
  mockCheckRequestRateLimit: vi.fn(),
}));
const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreAnalyticsEnabled = vi.hoisted(() => vi.fn(() => false));
const mockIsFirestoreContentBackendEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestorePublishedPostIdBySlug = vi.hoisted(() => vi.fn());
const mockRecordFirestorePostView = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreAnalyticsEnabled: mockIsFirestoreAnalyticsEnabled,
  isFirestoreContentBackendEnabled: mockIsFirestoreContentBackendEnabled,
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestorePublishedPostIdBySlug: mockGetFirestorePublishedPostIdBySlug,
}));
vi.mock("@/lib/firebase/firestore-analytics", () => ({
  recordFirestorePostView: mockRecordFirestorePostView,
}));
vi.mock("@/lib/post-cache", () => ({ revalidatePostListCaches: mockRevalidatePostListCaches }));
vi.mock("@/lib/rate-limit", async () => {
  const actual = await vi.importActual<typeof import("@/lib/rate-limit")>("@/lib/rate-limit");
  return { ...actual, checkRequestRateLimit: mockCheckRequestRateLimit };
});

import { POST } from "@/app/api/posts-by-slug/[slug]/views/route";
import { VISITOR_ID_COOKIE } from "@/lib/analytics/visitor-identity";

const params = { params: Promise.resolve({ slug: "popular-post" }) };

describe("POST /api/posts-by-slug/[slug]/views", () => {
  beforeEach(() => {
    mockPrisma.post.findUnique.mockReset();
    mockPrisma.postView.create.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreAnalyticsEnabled.mockReset().mockReturnValue(false);
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestorePublishedPostIdBySlug.mockReset();
    mockRecordFirestorePostView.mockReset();
    mockRevalidatePostListCaches.mockReset();
    mockCheckRequestRateLimit.mockReset();
    mockCheckRequestRateLimit.mockReturnValue({
      allowed: true,
      count: 1,
      remaining: 59,
      resetTime: Date.now() + 60000,
    });
  });

  it("조회 기록에 성공해도 콘텐츠 목록 캐시를 무효화하지 않는다", async () => {
    mockPrisma.post.findUnique.mockResolvedValue({ id: "post-1" });
    mockPrisma.postView.create.mockResolvedValue({ id: "view-1" });

    const response = await POST(
      new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", { method: "POST" }),
      params
    );

    expect(response.status).toBe(201);
    expect(mockPrisma.postView.create).toHaveBeenCalledWith({
      data: {
        postId: "post-1",
        visitorId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i),
        ipAddress: "unknown",
        userAgent: "unknown",
      },
    });
    expect(mockRevalidatePostListCaches).not.toHaveBeenCalled();
    const storedVisitorId = mockPrisma.postView.create.mock.calls[0][0].data.visitorId;
    expect(response.headers.get("set-cookie")).toContain(`${VISITOR_ID_COOKIE}=${storedVisitorId}`);
  });

  it("기존 visitorId 쿠키를 조회 기록에 저장해 반복 사용자를 dedupe할 수 있게 한다", async () => {
    const visitorId = "11111111-1111-4111-8111-111111111111";
    mockPrisma.post.findUnique.mockResolvedValue({ id: "post-1" });
    mockPrisma.postView.create.mockResolvedValue({ id: "view-1" });

    const response = await POST(
      new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", {
        method: "POST",
        headers: { Cookie: `${VISITOR_ID_COOKIE}=${visitorId}` },
      }),
      params
    );

    expect(response.status).toBe(201);
    expect(mockPrisma.postView.create).toHaveBeenCalledWith({
      data: {
        postId: "post-1",
        visitorId,
        ipAddress: "unknown",
        userAgent: "unknown",
      },
    });
  });

  it("조회 기록 저장에 실패해도 콘텐츠 목록 캐시를 무효화하지 않는다", async () => {
    mockPrisma.post.findUnique.mockResolvedValue({ id: "post-1" });
    mockPrisma.postView.create.mockRejectedValue(new Error("Database unavailable"));

    const response = await POST(
      new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", { method: "POST" }),
      params
    );

    expect(response.status).toBe(500);
    expect(mockRevalidatePostListCaches).not.toHaveBeenCalled();
  });

  it("반복 조회를 저장하되 콘텐츠 목록을 다시 계산시키지 않는다", async () => {
    mockPrisma.post.findUnique.mockResolvedValue({ id: "post-1" });
    mockPrisma.postView.create.mockResolvedValue({ id: "view-1" });

    for (let index = 0; index < 5; index++) {
      const response = await POST(
        new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", { method: "POST" }),
        params
      );
      expect(response.status).toBe(201);
    }
    expect(mockPrisma.postView.create).toHaveBeenCalledTimes(5);
    expect(mockRevalidatePostListCaches).not.toHaveBeenCalled();
  });

  it("조회 rate limit을 초과하면 DB 조회 전에 429를 반환한다", async () => {
    mockCheckRequestRateLimit.mockReturnValue({
      allowed: false,
      count: 60,
      remaining: 0,
      resetTime: Date.now() + 60000,
    });

    const response = await POST(
      new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", {
        method: "POST",
        headers: { "x-forwarded-for": "203.0.113.10" },
      }),
      params
    );
    const data = await response.json();

    expect(response.status).toBe(429);
    expect(data.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(response.headers.get("Retry-After")).toBeTruthy();
    expect(mockPrisma.post.findUnique).not.toHaveBeenCalled();
  });

  it("Firestore가 활성화되면 게시글 ID와 조회 기록을 Firestore에서 처리한다", async () => {
    const firestore = {};
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockIsFirestoreAnalyticsEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePublishedPostIdBySlug.mockResolvedValue("post-1");

    const response = await POST(
      new NextRequest("http://localhost:3000/api/posts-by-slug/popular-post/views", { method: "POST" }),
      params
    );

    expect(response.status).toBe(201);
    expect(mockGetFirestorePublishedPostIdBySlug).toHaveBeenCalledWith(firestore, "popular-post");
    expect(mockRecordFirestorePostView).toHaveBeenCalledWith(
      firestore,
      expect.objectContaining({ postId: "post-1", ipAddress: "unknown", userAgent: "unknown" })
    );
    expect(mockPrisma.post.findUnique).not.toHaveBeenCalled();
  });
});
