import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn(() => true) }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({ getFirestoreAdminPost: vi.fn(), updateFirestorePost: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { PATCH } from "@/app/api/posts/[id]/route";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreAdminPost, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestoreAdminPost = vi.mocked(getFirestoreAdminPost);
const mockUpdateFirestorePost = vi.mocked(updateFirestorePost);
const firestore = {} as ReturnType<typeof getAdminFirestore>;
const context = { params: Promise.resolve({ id: "post-1" }) };

function request(body: object) {
  return new NextRequest("http://localhost/api/posts/post-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function existingPost() {
  return {
    id: "post-1",
    slug: "existing-post",
    subSlug: null,
    title: "기존 글",
    content: "본문",
    excerpt: null,
    published: true,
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

describe("PATCH /api/posts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockGetFirestoreAdminPost.mockResolvedValue(existingPost());
  });

  it("정규화된 게시글 필드를 Firestore helper로 갱신한다", async () => {
    mockUpdateFirestorePost.mockResolvedValue({ ...existingPost(), slug: "new-slug", subSlug: null, title: "수정된 글" });
    const response = await PATCH(request({ title: "수정된 글", slug: " new-slug ", subSlug: "   " }), context);
    expect(response.status).toBe(200);
    expect(mockUpdateFirestorePost).toHaveBeenCalledWith(firestore, "post-1", {
      title: "수정된 글",
      slug: "new-slug",
      subSlug: "",
    });
  });

  it("FireStore URL 중복은 409로 반환한다", async () => {
    mockUpdateFirestorePost.mockRejectedValue(new Error("Firestore post URL is already in use."));
    const response = await PATCH(request({ slug: "taken" }), context);
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ details: { field: "url" } });
  });

  it("잘못된 type과 tags payload를 거부한다", async () => {
    expect((await PATCH(request({ type: "ARTICLE" }), context)).status).toBe(400);
    expect((await PATCH(request({ tags: ["React", 1] }), context)).status).toBe(400);
    expect(mockUpdateFirestorePost).not.toHaveBeenCalled();
  });
});
