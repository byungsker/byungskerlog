import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: vi.fn() }));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestoreBookById: vi.fn(),
  getFirestoreBookList: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  createFirestoreBook: vi.fn(),
  updateFirestoreBook: vi.fn(),
  deleteFirestoreBook: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET, POST } from "@/app/api/books/route";
import { DELETE, GET as getBook, PUT } from "@/app/api/books/[id]/route";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreBookById, getFirestoreBookList } from "@/lib/firebase/firestore-content";
import { createFirestoreBook, deleteFirestoreBook, updateFirestoreBook } from "@/lib/firebase/firestore-admin-content";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockGetFirestoreBookById = vi.mocked(getFirestoreBookById);
const mockGetFirestoreBookList = vi.mocked(getFirestoreBookList);
const mockCreateFirestoreBook = vi.mocked(createFirestoreBook);
const mockUpdateFirestoreBook = vi.mocked(updateFirestoreBook);
const mockDeleteFirestoreBook = vi.mocked(deleteFirestoreBook);
const firestore = {} as ReturnType<typeof getAdminFirestore>;

function request(path: string, method = "GET", body?: object) {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
}

const context = (id: string) => ({ params: Promise.resolve({ id }) });

describe("Firestore 책 API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(firestore);
  });

  it("정렬된 책 목록과 게시글 수를 반환한다", async () => {
    mockGetFirestoreBookList.mockResolvedValue([
      {
        id: "book-1",
        title: "클린 코드",
        author: "로버트 C. 마틴",
        slug: "clean-code",
        coverImage: null,
        startedAt: null,
        finishedAt: new Date("2026-01-10T00:00:00.000Z"),
        summary: "요약",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        updatedAt: new Date("2026-01-02T00:00:00.000Z"),
        _count: { posts: 3 },
      },
    ]);

    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject([{ id: "book-1", _count: { posts: 3 } }]);
    expect(mockGetFirestoreBookList).toHaveBeenCalledWith(firestore);
  });

  it("인증된 사용자가 책을 생성한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCreateFirestoreBook.mockResolvedValue({
      id: "book-1",
      title: "Clean Code",
      author: "Robert Martin",
      slug: "clean-code",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    });

    const response = await POST(request("/api/books", "POST", { title: "Clean Code", author: "Robert Martin" }));
    expect(response.status).toBe(201);
    expect(mockCreateFirestoreBook).toHaveBeenCalledWith(firestore, {
      title: "Clean Code",
      author: "Robert Martin",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
    });
  });

  it("비인증 책 생성과 필수 제목 누락을 차단한다", async () => {
    mockGetAuthUser.mockResolvedValue(null);
    expect((await POST(request("/api/books", "POST", { title: "Test" }))).status).toBe(401);

    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    expect((await POST(request("/api/books", "POST", { author: "Test" }))).status).toBe(400);
    expect(mockCreateFirestoreBook).not.toHaveBeenCalled();
  });

  it("책 상세를 조회하고 없으면 404를 반환한다", async () => {
    mockGetFirestoreBookById.mockResolvedValueOnce({
      id: "book-1",
      title: "클린 코드",
      author: "로버트 C. 마틴",
      slug: "clean-code",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      posts: [{ id: "post-1", title: "1장" }],
    } as never);

    const response = await getBook(request("/api/books/book-1"), context("book-1"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ id: "book-1", posts: [{ id: "post-1" }] });
    mockGetFirestoreBookById.mockResolvedValueOnce(null);
    expect((await getBook(request("/api/books/missing"), context("missing"))).status).toBe(404);
  });

  it("책을 수정하고 삭제한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockUpdateFirestoreBook.mockResolvedValue({ id: "book-1", title: "Updated" } as never);
    const updateResponse = await PUT(
      request("/api/books/book-1", "PUT", { title: "Updated", startedAt: "2026-01-01T00:00:00.000Z" }),
      context("book-1")
    );
    expect(updateResponse.status).toBe(200);
    expect(mockUpdateFirestoreBook).toHaveBeenCalledWith(
      firestore,
      "book-1",
      expect.objectContaining({ title: "Updated", startedAt: new Date("2026-01-01T00:00:00.000Z") })
    );

    mockDeleteFirestoreBook.mockResolvedValue(true);
    expect((await DELETE(request("/api/books/book-1", "DELETE"), context("book-1"))).status).toBe(204);
    expect(mockDeleteFirestoreBook).toHaveBeenCalledWith(firestore, "book-1");
  });
});
