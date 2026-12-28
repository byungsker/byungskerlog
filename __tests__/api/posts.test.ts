import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { FirestorePostRecord } from "@/lib/firebase/firestore-admin-posts";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({
  createFirestorePost: vi.fn(),
  getFirestoreAdminPosts: vi.fn(),
  updateFirestorePost: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-analytics", () => ({ getFirestoreReadingStatsByPost: vi.fn() }));
vi.mock("@/lib/analytics/post-view-stats", () => ({ getDistinctPostViewStats: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { GET, POST } from "@/app/api/posts/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getDistinctPostViewStats } from "@/lib/analytics/post-view-stats";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreReadingStatsByPost } from "@/lib/firebase/firestore-analytics";
import { createFirestorePost, getFirestoreAdminPosts } from "@/lib/firebase/firestore-admin-posts";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetDistinctPostViewStats = vi.mocked(getDistinctPostViewStats);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestoreReadingStatsByPost = vi.mocked(getFirestoreReadingStatsByPost);
const mockCreateFirestorePost = vi.mocked(createFirestorePost);
const mockGetFirestoreAdminPosts = vi.mocked(getFirestoreAdminPosts);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

function post(overrides: Partial<FirestorePostRecord> = {}): FirestorePostRecord {
  return {
    id: "post-1",
    slug: "post-one",
    subSlug: null,
    title: "첫 번째 글",
    content: "본문",
    excerpt: null,
    published: true,
    createdAt: new Date("2026-08-02T00:00:00.000Z"),
    updatedAt: new Date("2026-08-02T00:00:00.000Z"),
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
    tags: [{ id: "tag-1", name: "React", slug: "react" }],
    series: null,
    ...overrides,
  };
}

function request(path: string, method = "GET", body?: object) {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("Firestore 게시글 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsAuthorizedAdmin.mockReturnValue(false);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreAdminPosts.mockResolvedValue([post()]);
    mockGetDistinctPostViewStats.mockResolvedValue([]);
    mockGetFirestoreReadingStatsByPost.mockResolvedValue(new Map());
  });

  it("공개 게시글을 필터링하고 페이지로 나눈다", async () => {
    mockGetFirestoreAdminPosts.mockResolvedValue([
      post(),
      post({ id: "post-2", slug: "post-two", title: "두 번째 글", published: false }),
      post({ id: "hidden", slug: "웹앱에서-스플래시-스크린-만들기", published: true }),
    ]);
    const response = await GET(request("/api/posts?page=1&limit=1&type=LONG&tag=React"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      posts: [
        {
          id: "post-1",
          title: "첫 번째 글",
          tags: ["React"],
          updatedAt: "2026-08-02T00:00:00.000Z",
        },
      ],
      pagination: { page: 1, limit: 1, total: 1, totalPages: 1 },
    });
    expect(mockGetFirestoreAdminPosts).toHaveBeenCalledWith(firestore);
  });

  it("비공개 게시글 포함 요청을 인증과 admin allowlist로 보호한다", async () => {
    mockGetAuthUser.mockResolvedValue(null);
    expect((await GET(request("/api/posts?includeUnpublished=true"))).status).toBe(401);
    mockGetAuthUser.mockResolvedValue({ id: "member-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(false);
    expect((await GET(request("/api/posts?includeUnpublished=true"))).status).toBe(403);
  });

  it("admin 목록에만 view와 reading statistics를 포함한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetDistinctPostViewStats.mockResolvedValue([{ postId: "post-1", totalViews: 12, dailyViews: 3 }]);
    mockGetFirestoreReadingStatsByPost.mockResolvedValue(
      new Map([["post-1", { sessions: 4, averageDepth: 80, completed: 2 }]])
    );
    const response = await GET(request("/api/posts?includeUnpublished=true"));
    await expect(response.json()).resolves.toMatchObject({
      posts: [{ totalViews: 12, dailyViews: 3, readingSessions: 4, avgScrollDepth: 80, completionRate: 50 }],
    });
  });

  it("글 생성은 Firestore에 저장하고 연결된 short post를 연결한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockCreateFirestorePost
      .mockResolvedValueOnce(post({ id: "long-1", slug: "new-post", title: "새 글", tags: [] }))
      .mockResolvedValueOnce(post({ id: "short-1", slug: "new-short", type: "SHORT", published: true, tags: [] }));

    const response = await POST(
      request("/api/posts", "POST", {
        title: "새 글",
        slug: "new-post",
        content: "본문",
        tags: ["React"],
        createShortPost: true,
        shortPostSlug: "new-short",
        shortPostContent: "짧은 내용",
      })
    );

    expect(response.status).toBe(201);
    expect(mockCreateFirestorePost).toHaveBeenNthCalledWith(1, firestore, expect.objectContaining({ slug: "new-post", type: "LONG" }));
    expect(mockCreateFirestorePost).toHaveBeenNthCalledWith(2, firestore, expect.objectContaining({ slug: "new-short", type: "SHORT" }));
  });

  it("게시글 생성은 admin 권한과 필수 필드를 요구한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "member-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    expect((await POST(request("/api/posts", "POST", { title: "새 글", slug: "new", content: "본문" }))).status).toBe(403);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    expect((await POST(request("/api/posts", "POST", { title: "새 글" }))).status).toBe(400);
    expect(mockCreateFirestorePost).not.toHaveBeenCalled();
  });
});
