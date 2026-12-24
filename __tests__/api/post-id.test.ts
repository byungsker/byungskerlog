import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({ getFirestoreAdminPost: vi.fn(), updateFirestorePost: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { PATCH } from "@/app/api/posts/[id]/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreAdminPost, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";
import { revalidatePath } from "next/cache";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestoreAdminPost = vi.mocked(getFirestoreAdminPost);
const mockUpdateFirestorePost = vi.mocked(updateFirestorePost);
const paths = vi.mocked(revalidatePath);
const firestore = {} as ReturnType<typeof getAdminFirestore>;
const context = { params: Promise.resolve({ id: "post-1" }) };

function request(body: object) {
  return new NextRequest("http://localhost/api/posts/post-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const post = { id: "post-1", slug: "canonical-post", subSlug: "old-alias" } as never;

describe("PATCH /api/posts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetFirestoreAdminPost.mockResolvedValue(post);
    mockUpdateFirestorePost.mockResolvedValue(post);
  });

  it("게시글 수정 후 sitemap과 RSS 캐시를 무효화한다", async () => {
    const response = await PATCH(request({ title: "수정된 글" }), context);
    expect(response.status).toBe(200);
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });

  it("sub-slug 수정 후 이전·새 공개 경로를 모두 무효화한다", async () => {
    mockUpdateFirestorePost.mockResolvedValue({ id: "post-1", slug: "canonical-post", subSlug: "new-alias" } as never);
    const response = await PATCH(request({ subSlug: "new-alias" }), context);
    expect(response.status).toBe(200);
    for (const slug of ["canonical-post", "old-alias", "new-alias"]) {
      expect(paths).toHaveBeenCalledWith(`/posts/${slug}`);
      expect(paths).toHaveBeenCalledWith(`/short/${slug}`);
    }
  });
});
