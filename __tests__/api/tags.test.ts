import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({ getFirestorePublicTagList: vi.fn() }));

import { GET } from "@/app/api/tags/route";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicTagList } from "@/lib/firebase/firestore-content";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestorePublicTagList = vi.mocked(getFirestorePublicTagList);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

describe("태그 목록 조회 GET /api/tags", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePublicTagList.mockResolvedValue([]);
  });

  it("Firestore의 공개 indexable 게시글 수를 반환한다", async () => {
    mockGetFirestorePublicTagList.mockResolvedValue([
      { id: "tag-1", slug: "frontend", tag: "frontend", count: 1 },
    ]);

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual([{ tag: "frontend", count: 1, id: "tag-1", slug: "frontend" }]);
    expect(mockGetFirestorePublicTagList).toHaveBeenCalledWith(firestore);
  });

  it("Firestore 조회 오류를 500 응답으로 처리한다", async () => {
    mockGetFirestorePublicTagList.mockRejectedValue(new Error("Firestore unavailable"));

    const response = await GET();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "Failed to fetch tags" });
  });
});
