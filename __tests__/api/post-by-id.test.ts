import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({ getFirestoreAdminPost: vi.fn() }));

import { GET } from "@/app/api/posts/[id]/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreAdminPost } from "@/lib/firebase/firestore-admin-posts";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestoreAdminPost = vi.mocked(getFirestoreAdminPost);
const firestore = {} as ReturnType<typeof getAdminFirestore>;
const context = { params: Promise.resolve({ id: "post-1" }) };

function post(published: boolean) {
  return {
    id: "post-1",
    slug: published ? "public-post" : "draft-post",
    subSlug: null,
    title: published ? "공개 글" : "초안",
    content: "본문",
    excerpt: null,
    published,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    seriesId: null,
    thumbnail: null,
    type: "LONG" as const,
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
}

describe("GET /api/posts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
  });

  it("공개 게시글을 반환한다", async () => {
    mockGetFirestoreAdminPost.mockResolvedValue(post(true));
    const response = await GET(new NextRequest("http://localhost/api/posts/post-1"), context);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ title: "공개 글" });
  });

  it("비공개 게시글은 비관리자에게 404로 숨긴다", async () => {
    mockGetFirestoreAdminPost.mockResolvedValue(post(false));
    mockGetAuthUser.mockResolvedValue(null);
    const response = await GET(new NextRequest("http://localhost/api/posts/post-1"), context);
    expect(response.status).toBe(404);
  });

  it("관리자는 비공개 게시글을 조회할 수 있다", async () => {
    mockGetFirestoreAdminPost.mockResolvedValue(post(false));
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    const response = await GET(new NextRequest("http://localhost/api/posts/post-1"), context);
    expect(response.status).toBe(200);
  });

  it("Firestore에 없는 글은 404를 반환한다", async () => {
    mockGetFirestoreAdminPost.mockResolvedValue(null);
    const response = await GET(new NextRequest("http://localhost/api/posts/post-1"), context);
    expect(response.status).toBe(404);
  });
});
