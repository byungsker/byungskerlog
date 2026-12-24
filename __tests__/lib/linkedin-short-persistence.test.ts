import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NormalizedLinkedInShortImportRecord } from "@/lib/linkedin-short-import";
import { importLinkedInShorts } from "@/lib/server/linkedin-short-persistence";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestorePost, getFirestoreAdminPosts, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-admin-posts", () => ({
  createFirestorePost: vi.fn(),
  getFirestoreAdminPosts: vi.fn(),
  updateFirestorePost: vi.fn(),
}));

const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockCreateFirestorePost = vi.mocked(createFirestorePost);
const mockGetFirestoreAdminPosts = vi.mocked(getFirestoreAdminPosts);
const mockUpdateFirestorePost = vi.mocked(updateFirestorePost);

function createRecord(url: string | null, title = "LinkedIn 글"): NormalizedLinkedInShortImportRecord {
  return {
    title,
    content: "본문 내용",
    publishedAt: new Date("2026-08-10T00:00:00.000Z"),
    url,
  };
}

describe("LinkedIn SHORT 영속화", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("기존 글은 갱신하고 URL이 없는 레코드는 건너뛴다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreAdminPosts.mockResolvedValue([
      {
        id: "existing",
        slug: "existing",
        subSlug: null,
        title: "기존 글",
        content: "내용",
        excerpt: null,
        published: true,
        createdAt: new Date("2026-01-01"),
        updatedAt: new Date("2026-01-01"),
        seriesId: null,
        thumbnail: null,
        type: "SHORT",
        linkedinUrl: "https://www.linkedin.com/posts/existing",
        threadsUrl: null,
        linkedinContent: null,
        threadsContent: [],
        linkedShortPostId: null,
        bookId: null,
        tagIds: [],
        tags: [],
        series: null,
      },
    ]);
    mockUpdateFirestorePost.mockResolvedValue({ id: "existing" } as never);

    const summary = await importLinkedInShorts([createRecord("https://www.linkedin.com/posts/existing"), createRecord(null)]);

    expect(mockUpdateFirestorePost).toHaveBeenCalledWith(firestore, "existing", expect.objectContaining({ type: "SHORT", published: true }));
    expect(summary).toEqual({ imported: 1, skipped: 1, created: 0, updated: 1 });
  });

  it("새 글은 slug 충돌을 피해서 생성하고 생성 카운트를 보고한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreAdminPosts.mockResolvedValue([]);
    mockCreateFirestorePost.mockResolvedValue({ id: "created", slug: "새-글" } as never);

    const summary = await importLinkedInShorts([createRecord("https://www.linkedin.com/posts/new", "새 글")]);

    expect(mockCreateFirestorePost).toHaveBeenCalledWith(firestore, expect.objectContaining({ slug: "새-글", linkedinUrl: "https://www.linkedin.com/posts/new" }));
    expect(summary).toEqual({ imported: 1, skipped: 0, created: 1, updated: 0 });
  });

  it("생성 직전 slug 충돌이 발생해도 다음 slug로 재시도한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreAdminPosts.mockResolvedValue([]);
    mockCreateFirestorePost
      .mockRejectedValueOnce(new Error("Firestore post URL is already in use."))
      .mockResolvedValueOnce({ id: "created", slug: "경쟁-글-2" } as never);

    const summary = await importLinkedInShorts([createRecord("https://www.linkedin.com/posts/race", "경쟁 글")]);

    expect(mockCreateFirestorePost).toHaveBeenNthCalledWith(2, firestore, expect.objectContaining({ slug: "경쟁-글-2" }));
    expect(summary).toEqual({ imported: 1, skipped: 0, created: 1, updated: 0 });
  });
});
