import { beforeEach, describe, expect, it, vi } from "vitest";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextRequest } from "next/server";

vi.mock("@/lib/prisma", async () => {
  const { mockPrisma } = await import("../mocks/prisma");
  return { prisma: mockPrisma };
});

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(),
  isAuthorizedAdmin: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: vi.fn(),
  isFirestoreAnalyticsEnabled: vi.fn(() => false),
  isFirestoreContentBackendEnabled: vi.fn(() => false),
  isFirestoreContentSyncEnabled: vi.fn(() => false),
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestorePublicPostArchivePage: vi.fn(),
  getFirestoreTagPageData: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import { GET, POST } from "@/app/api/posts/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestorePublicPostArchivePage, getFirestoreTagPageData } from "@/lib/firebase/firestore-content";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockRevalidatePath = vi.mocked(revalidatePath);
const mockRevalidateTag = vi.mocked(revalidateTag);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestorePublicPostArchivePage = vi.mocked(getFirestorePublicPostArchivePage);
const mockGetFirestoreTagPageData = vi.mocked(getFirestoreTagPageData);

function createGetRequest(path: string): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"));
}

function createPostRequest(path: string, body: object): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("게시글 목록 조회 GET /api/posts", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.readingSession.groupBy.mockResolvedValue([]);
    mockGetAuthUser.mockReset();
    mockIsAuthorizedAdmin.mockReset();
    mockRevalidatePath.mockReset();
    mockRevalidateTag.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestorePublicPostArchivePage.mockReset();
    mockGetFirestoreTagPageData.mockReset();
  });

  it("게시글 목록을 성공적으로 조회한다", async () => {
    const mockPosts = [
      {
        id: "1",
        slug: "test-post",
        title: "테스트 포스트",
        content: "내용",
        excerpt: "발췌문",
        thumbnail: null,
        tags: [{ name: "test" }],
        type: "LONG",
        published: true,
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        series: null,
        subSlug: null,
      },
    ];

    mockPrisma.post.count.mockResolvedValue(1);
    mockPrisma.post.findMany.mockResolvedValue(mockPosts);
    mockPrisma.readingSession.findMany.mockResolvedValue([]);

    const request = createGetRequest("/api/posts");
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts).toHaveLength(1);
    expect(data.posts[0].title).toBe("테스트 포스트");
    expect(data.pagination.total).toBe(1);
    expect(mockPrisma.post.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ slug: { notIn: ["웹앱에서-스플래시-스크린-만들기"] } }),
      })
    );
  });

  it("비관리자 공개 응답에는 조회수 통계를 포함하지 않는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);
    mockPrisma.post.count.mockResolvedValue(1);
    mockPrisma.post.findMany.mockResolvedValue([
      {
        id: "1",
        slug: "test-post",
        title: "테스트 포스트",
        content: "내용",
        excerpt: null,
        thumbnail: null,
        tags: [],
        type: "LONG",
        published: true,
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        series: null,
        subSlug: null,
      },
    ]);
    mockPrisma.$queryRaw.mockResolvedValue([{ postId: "1", totalViews: BigInt(12), dailyViews: BigInt(3) }]);
    mockPrisma.readingSession.findMany.mockResolvedValue([]);

    const response = await GET(createGetRequest("/api/posts?sortBy=popular"));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts[0]).not.toHaveProperty("totalViews");
    expect(data.posts[0]).not.toHaveProperty("dailyViews");
  });

  it("관리자 목록은 화면에 필요한 필드와 집계 결과만 조회한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockPrisma.post.count.mockResolvedValue(1);
    mockPrisma.post.findMany.mockResolvedValue([
      {
        id: "1",
        slug: "test-post",
        subSlug: null,
        title: "테스트 포스트",
        excerpt: "발췌문",
        tags: [],
        type: "LONG",
        published: true,
        createdAt: new Date("2024-01-01"),
        linkedinUrl: null,
        threadsUrl: null,
      },
    ]);
    mockPrisma.$queryRaw.mockResolvedValue([{ postId: "1", totalViews: BigInt(12), dailyViews: BigInt(3) }]);
    mockPrisma.readingSession.groupBy
      .mockResolvedValueOnce([
        {
          postId: "1",
          _count: { _all: 4 },
          _avg: { maxScrollDepth: 80 },
        },
      ])
      .mockResolvedValueOnce([{ postId: "1", _count: { _all: 2 } }]);

    const response = await GET(createGetRequest("/api/posts?includeUnpublished=true"));
    const data = await response.json();
    const select = vi.mocked(mockPrisma.post.findMany).mock.calls[0][0]?.select;

    expect(response.status).toBe(200);
    expect(data.posts[0]).toMatchObject({
      totalViews: 12,
      dailyViews: 3,
      readingSessions: 4,
      avgScrollDepth: 80,
      completionRate: 50,
    });
    expect(select).toEqual(
      expect.objectContaining({
        id: true,
        title: true,
        linkedinUrl: true,
        threadsUrl: true,
      })
    );
    expect(select).not.toHaveProperty("content");
    expect(select).not.toHaveProperty("thumbnail");
    expect(select).not.toHaveProperty("series");
    expect(mockPrisma.readingSession.findMany).not.toHaveBeenCalled();
  });

  it("관리자 공개 목록 응답에는 조회수 통계를 포함한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockPrisma.post.count.mockResolvedValue(1);
    mockPrisma.post.findMany.mockResolvedValue([
      {
        id: "1",
        slug: "test-post",
        title: "테스트 포스트",
        content: "내용",
        excerpt: null,
        thumbnail: null,
        tags: [],
        type: "LONG",
        published: true,
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        series: null,
        subSlug: null,
      },
    ]);
    mockPrisma.$queryRaw.mockResolvedValue([{ postId: "1", totalViews: BigInt(12), dailyViews: BigInt(3) }]);
    mockPrisma.readingSession.findMany.mockResolvedValue([]);

    const response = await GET(createGetRequest("/api/posts"));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts[0]).toMatchObject({ totalViews: 12, dailyViews: 3 });
  });

  it("쿼리 파라미터로 필터링할 수 있다", async () => {
    mockPrisma.post.count.mockResolvedValue(0);
    mockPrisma.post.findMany.mockResolvedValue([]);
    mockPrisma.readingSession.findMany.mockResolvedValue([]);

    const request = createGetRequest("/api/posts?tag=react&type=LONG&page=2&limit=10");
    const response = await GET(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts).toHaveLength(0);
    expect(data.pagination.page).toBe(2);
    expect(data.pagination.limit).toBe(10);
  });

  it("Firestore가 활성화되면 공개 태그 조회를 Firestore에서 페이지 단위로 반환한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    const createdAt = new Date("2024-01-01T00:00:00.000Z");
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreTagPageData.mockResolvedValue({
      id: "tag-1",
      name: "react",
      slug: "react",
      indexablePostCount: 2,
      posts: [
        {
          id: "post-1",
          title: "첫 글",
          slug: "first-post",
          subSlug: null,
          excerpt: null,
          content: "내용",
          thumbnail: null,
          type: "LONG",
          published: true,
          createdAt,
          updatedAt: createdAt,
          tags: ["react"],
          series: null,
        },
        {
          id: "post-2",
          title: "둘째 글",
          slug: "second-post",
          subSlug: null,
          excerpt: null,
          content: "내용",
          thumbnail: null,
          type: "SHORT",
          published: true,
          createdAt,
          updatedAt: createdAt,
          tags: ["react"],
          series: null,
        },
      ],
    });

    const response = await GET(createGetRequest("/api/posts?tag=react&page=2&limit=1"));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts.map((post: { slug: string }) => post.slug)).toEqual(["second-post"]);
    expect(data.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(mockGetFirestoreTagPageData).toHaveBeenCalledWith(firestore, "react");
    expect(mockPrisma.post.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.post.count).not.toHaveBeenCalled();
  });

  it("Firestore가 활성화되면 공개 기본·type 목록을 Firestore에서 조회한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    const createdAt = new Date("2024-01-01T00:00:00.000Z");
    mockGetAuthUser.mockResolvedValue(null);
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePublicPostArchivePage.mockResolvedValue({
      posts: [
        {
          id: "post-short",
          slug: "short-post",
          subSlug: null,
          title: "Short 글",
          excerpt: null,
          content: "내용",
          thumbnail: null,
          tags: [],
          type: "SHORT",
          published: true,
          createdAt,
          updatedAt: createdAt,
          series: null,
        },
      ],
      pagination: { page: 2, limit: 1, total: 2, totalPages: 2 },
    });

    const response = await GET(createGetRequest("/api/posts?type=SHORT&page=2&limit=1"));
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts.map((post: { slug: string }) => post.slug)).toEqual(["short-post"]);
    expect(data.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });
    expect(mockGetFirestorePublicPostArchivePage).toHaveBeenCalledWith(firestore, {
      type: "SHORT",
      page: 2,
      limit: 1,
      sortBy: "desc",
    });
    expect(mockPrisma.post.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.post.count).not.toHaveBeenCalled();
  });

  it("비로그인 사용자는 비공개 게시글 목록을 요청할 수 없다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const response = await GET(createGetRequest("/api/posts?includeUnpublished=true"));
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.code).toBe("UNAUTHORIZED");
    expect(mockPrisma.post.findMany).not.toHaveBeenCalled();
  });

  it("관리자는 비공개 게시글을 포함해 조회할 수 있다", async () => {
    mockGetAuthUser.mockResolvedValue({
      id: "admin-1",
      primaryEmail: "admin@byungskerlog.com",
    } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockPrisma.post.count.mockResolvedValue(0);
    mockPrisma.post.findMany.mockResolvedValue([]);
    mockPrisma.readingSession.findMany.mockResolvedValue([]);

    const response = await GET(createGetRequest("/api/posts?includeUnpublished=true"));

    expect(response.status).toBe(200);
    expect(mockPrisma.post.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
  });
});

describe("게시글 생성 POST /api/posts", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockPrisma.post.findMany.mockResolvedValue([]);
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.readingSession.groupBy.mockResolvedValue([]);
    mockGetAuthUser.mockReset();
    mockIsAuthorizedAdmin.mockReset();
  });

  it("인증된 사용자가 게시글을 생성할 수 있다", async () => {
    mockGetAuthUser.mockResolvedValue({
      id: "admin-1",
      primaryEmail: "admin@byungskerlog.com",
    } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.create.mockResolvedValue({
      id: "new-post-1",
      slug: "new-post",
      title: "새 게시글",
      content: "내용입니다",
      excerpt: null,
      thumbnail: null,
      type: "LONG",
      published: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const request = createPostRequest("/api/posts", {
      title: "새 게시글",
      slug: "new-post",
      content: "내용입니다",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.title).toBe("새 게시글");
    expect(mockPrisma.post.create).toHaveBeenCalled();
    expect(mockRevalidatePath).toHaveBeenCalledWith("/sitemap.xml");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/feed.xml");
    expect(mockRevalidateTag).toHaveBeenCalledWith("posts", "max");
    expect(mockRevalidateTag).toHaveBeenCalledWith("short-posts", "max");
  });

  it("인증되지 않은 사용자는 401 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const request = createPostRequest("/api/posts", {
      title: "새 게시글",
      slug: "new-post",
      content: "내용입니다",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.code).toBe("UNAUTHORIZED");
  });

  it("관리자가 아닌 인증 사용자는 403 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue({
      id: "user-1",
      primaryEmail: "reader@example.com",
    } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(false);

    const response = await POST(
      createPostRequest("/api/posts", {
        title: "새 게시글",
        slug: "new-post",
        content: "내용입니다",
      })
    );
    const data = await response.json();

    expect(response.status).toBe(403);
    expect(data.code).toBe("FORBIDDEN");
    expect(mockPrisma.post.create).not.toHaveBeenCalled();
  });

  it("필수 필드가 누락되면 400 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue({
      id: "admin-1",
      primaryEmail: "admin@byungskerlog.com",
    } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);

    const request = createPostRequest("/api/posts", {
      title: "제목만",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.code).toBe("VALIDATION_ERROR");
  });
});
