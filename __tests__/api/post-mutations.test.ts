import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({
  deleteFirestorePost: vi.fn(),
  deleteFirestorePosts: vi.fn(),
  getFirestoreAdminPost: vi.fn(),
  updateFirestorePost: vi.fn(),
  updateFirestorePostPublishState: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-analytics", () => ({ deleteFirestorePostAnalytics: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { DELETE, PATCH } from "@/app/api/posts/[id]/route";
import { POST as bulkPost } from "@/app/api/posts/bulk/route";
import { PATCH as updateSubSlug } from "@/app/api/posts/[id]/sub-slug/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  deleteFirestorePost,
  deleteFirestorePosts,
  getFirestoreAdminPost,
  updateFirestorePost,
  updateFirestorePostPublishState,
} from "@/lib/firebase/firestore-admin-posts";
import { revalidatePath } from "next/cache";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockDeleteFirestorePost = vi.mocked(deleteFirestorePost);
const mockDeleteFirestorePosts = vi.mocked(deleteFirestorePosts);
const mockGetFirestoreAdminPost = vi.mocked(getFirestoreAdminPost);
const mockUpdateFirestorePost = vi.mocked(updateFirestorePost);
const mockUpdateFirestorePostPublishState = vi.mocked(updateFirestorePostPublishState);
const paths = vi.mocked(revalidatePath);
const firestore = {} as ReturnType<typeof getAdminFirestore>;
const params = { params: Promise.resolve({ id: "post-1" }) };

const post = { id: "post-1", slug: "canonical-post", subSlug: "old-alias" } as never;

function request(path: string, method: string, body?: object) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("Firestore 게시글 변경 권한과 캐시", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetFirestoreAdminPost.mockResolvedValue(post);
    mockUpdateFirestorePost.mockResolvedValue(post);
    mockDeleteFirestorePost.mockResolvedValue(post);
    mockUpdateFirestorePostPublishState.mockResolvedValue(["post-1"]);
    mockDeleteFirestorePosts.mockResolvedValue(["post-1"]);
  });

  it("관리자가 아닌 사용자의 PATCH, DELETE, bulk 변경을 거부한다", async () => {
    mockIsAuthorizedAdmin.mockReturnValue(false);
    expect((await PATCH(request("/api/posts/post-1", "PATCH", { title: "변조" }), params)).status).toBe(403);
    expect((await DELETE(request("/api/posts/post-1", "DELETE"), params)).status).toBe(403);
    expect((await bulkPost(request("/api/posts/bulk", "POST", { action: "publish", postIds: ["post-1"] }))).status).toBe(403);
    expect(mockUpdateFirestorePost).not.toHaveBeenCalled();
    expect(mockDeleteFirestorePost).not.toHaveBeenCalled();
  });

  it("관리자 PATCH 후 sitemap과 RSS cache를 무효화한다", async () => {
    expect((await PATCH(request("/api/posts/post-1", "PATCH", { title: "수정" }), params)).status).toBe(200);
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });

  it("관리자 sub-slug 수정 후 이전·새 경로를 무효화한다", async () => {
    mockUpdateFirestorePost.mockResolvedValue({ id: "post-1", slug: "canonical-post", subSlug: "new-alias" } as never);
    expect(
      (await updateSubSlug(request("/api/posts/post-1/sub-slug", "PATCH", { subSlug: "new-alias" }), params)).status
    ).toBe(200);
    for (const slug of ["canonical-post", "old-alias", "new-alias"]) {
      expect(paths).toHaveBeenCalledWith(`/posts/${slug}`);
      expect(paths).toHaveBeenCalledWith(`/short/${slug}`);
    }
  });

  it("관리자 게시글 삭제 후 sitemap과 RSS cache를 무효화한다", async () => {
    expect((await DELETE(request("/api/posts/post-1", "DELETE"), params)).status).toBe(200);
    expect(paths).toHaveBeenCalledWith("/posts/canonical-post");
    expect(paths).toHaveBeenCalledWith("/short/old-alias");
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });

  it.each(["publish", "unpublish", "delete"] as const)("bulk %s는 Firestore API를 호출하고 목록 cache를 무효화한다", async (action) => {
    const response = await bulkPost(request("/api/posts/bulk", "POST", { action, postIds: ["post-1"] }));
    expect(response.status).toBe(200);
    if (action === "delete") expect(mockDeleteFirestorePosts).toHaveBeenCalledWith(firestore, ["post-1"]);
    else expect(mockUpdateFirestorePostPublishState).toHaveBeenCalledWith(firestore, ["post-1"], action === "publish");
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });
});
