import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({ getFirestorePublicPostArchive: vi.fn() }));
vi.mock("next/cache", () => ({
  unstable_cache: (callback: () => unknown) => callback,
}));
vi.mock("@/components/post/PostListClient", () => ({
  PostListClient: () => null,
}));

import { PostListLoader } from "@/components/post/PostListLoader";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicPostArchive } from "@/lib/firebase/firestore-content";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestorePublicPostArchive = vi.mocked(getFirestorePublicPostArchive);

describe("PostListLoader", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue({} as ReturnType<typeof getAdminFirestore>);
  });

  it("DB 오류를 빈 목록으로 변환하지 않고 error boundary로 전달한다", async () => {
    mockGetFirestorePublicPostArchive.mockRejectedValue(new Error("Firestore unavailable"));

    await expect(PostListLoader()).rejects.toThrow("Firestore unavailable");
  });
});
