import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({ getFirestorePostBySlug: vi.fn() }));

import { getPost } from "@/lib/post-data";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePostBySlug } from "@/lib/firebase/firestore-content";

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestorePostBySlug = vi.mocked(getFirestorePostBySlug);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

describe("공개 게시글 조회", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePostBySlug.mockResolvedValue(null);
  });

  it("Firestore 조회 helper를 통해 게시글을 찾고 tag 이름을 반환한다", async () => {
    mockGetFirestorePostBySlug.mockResolvedValue({
      id: "post-1",
      slug: "published-post",
      subSlug: null,
      title: "공개 글",
      content: "본문",
      excerpt: null,
      published: true,
      createdAt: new Date("2026-01-01"),
      updatedAt: new Date("2026-01-02"),
      seriesId: null,
      thumbnail: null,
      type: "LONG",
      linkedinUrl: null,
      threadsUrl: null,
      linkedinContent: null,
      threadsContent: [],
      linkedShortPostId: null,
      bookId: null,
      tags: [{ name: "Firestore" }],
      series: null,
      linkedShortPost: null,
      linkedLongPost: null,
    });

    await expect(getPost("published-post")).resolves.toMatchObject({ slug: "published-post", tags: ["Firestore"] });
    expect(mockGetFirestorePostBySlug).toHaveBeenCalledWith(firestore, "published-post", { includeSubSlug: true });
  });

  it("없는 게시글은 null을 반환한다", async () => {
    await expect(getPost("draft-post")).resolves.toBeNull();
    expect(mockGetFirestorePostBySlug).toHaveBeenCalledWith(firestore, "draft-post", { includeSubSlug: true });
  });
});
