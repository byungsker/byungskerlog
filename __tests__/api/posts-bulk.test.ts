import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({
  deleteFirestorePosts: vi.fn(),
  updateFirestorePostPublishState: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-analytics", () => ({ deleteFirestorePostAnalytics: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { POST } from "@/app/api/posts/bulk/route";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestorePosts, updateFirestorePostPublishState } from "@/lib/firebase/firestore-admin-posts";
import { revalidatePath } from "next/cache";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockIsAuthorizedAdmin = vi.mocked(isAuthorizedAdmin);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockDeleteFirestorePosts = vi.mocked(deleteFirestorePosts);
const mockUpdateFirestorePostPublishState = vi.mocked(updateFirestorePostPublishState);
const paths = vi.mocked(revalidatePath);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

function request(action: "publish" | "unpublish" | "delete", postIds: string[]) {
  return new NextRequest("http://localhost/api/posts/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, postIds }),
  });
}

describe("POST /api/posts/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockIsAuthorizedAdmin.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockUpdateFirestorePostPublishState.mockResolvedValue(["post-1"]);
    mockDeleteFirestorePosts.mockResolvedValue(["post-1"]);
  });

  it.each(["publish", "unpublish"] as const)("일괄 %s 후 sitemap과 RSS cache를 무효화한다", async (action) => {
    const response = await POST(request(action, ["post-1", "post-2"]));
    expect(response.status).toBe(200);
    expect(mockUpdateFirestorePostPublishState).toHaveBeenCalledWith(firestore, ["post-1", "post-2"], action === "publish");
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });

  it("일괄 delete는 글과 analytics를 삭제하고 cache를 무효화한다", async () => {
    const response = await POST(request("delete", ["post-1"]));
    expect(response.status).toBe(200);
    expect(mockDeleteFirestorePosts).toHaveBeenCalledWith(firestore, ["post-1"]);
    expect(paths).toHaveBeenCalledWith("/sitemap.xml");
    expect(paths).toHaveBeenCalledWith("/feed.xml");
  });

  it("관리자 권한이 없는 요청은 거부한다", async () => {
    mockIsAuthorizedAdmin.mockReturnValue(false);
    expect((await POST(request("publish", ["post-1"]))).status).toBe(403);
    expect(mockUpdateFirestorePostPublishState).not.toHaveBeenCalled();
  });
});
