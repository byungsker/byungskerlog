import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

// Mock Prisma before importing the route
import { vi } from "vitest";
vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: vi.fn(),
  isFirestoreContentBackendEnabled: vi.fn(() => false),
}));
vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestoreBookById: vi.fn(),
  getFirestoreBookList: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-content-sync", () => ({
  syncFirestoreBookFromPrisma: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  createFirestoreBook: vi.fn(),
  updateFirestoreBook: vi.fn(),
  deleteFirestoreBook: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET, POST } from "@/app/api/books/route";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreBookById, getFirestoreBookList } from "@/lib/firebase/firestore-content";
import { syncFirestoreBookFromPrisma } from "@/lib/firebase/firestore-content-sync";
import { createFirestoreBook, deleteFirestoreBook, updateFirestoreBook } from "@/lib/firebase/firestore-admin-content";
import { revalidatePath } from "next/cache";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestoreBookById = vi.mocked(getFirestoreBookById);
const mockGetFirestoreBookList = vi.mocked(getFirestoreBookList);
const mockSyncFirestoreBookFromPrisma = vi.mocked(syncFirestoreBookFromPrisma);
const mockCreateFirestoreBook = vi.mocked(createFirestoreBook);
const mockUpdateFirestoreBook = vi.mocked(updateFirestoreBook);
const mockDeleteFirestoreBook = vi.mocked(deleteFirestoreBook);
const mockRevalidatePath = vi.mocked(revalidatePath);

function resetFirestoreMocks() {
  mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
  mockGetAdminFirestore.mockReset();
  mockGetFirestoreBookById.mockReset();
  mockGetFirestoreBookList.mockReset();
  mockSyncFirestoreBookFromPrisma.mockReset();
  mockCreateFirestoreBook.mockReset();
  mockUpdateFirestoreBook.mockReset();
  mockDeleteFirestoreBook.mockReset();
  mockRevalidatePath.mockReset();
}

function createPostRequest(body: object): NextRequest {
  return new NextRequest(new URL("/api/books", "http://localhost:3000"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /api/books", () => {
  beforeEach(() => {
    resetPrismaMocks();
    resetFirestoreMocks();
  });

  it("책 목록을 성공적으로 조회한다", async () => {
    const mockBooks = [
      {
        id: "book-1",
        title: "클린 코드",
        author: "로버트 C. 마틴",
        slug: "clean-code",
        coverImage: "https://example.com/clean-code.jpg",
        readAt: new Date("2024-01-15"),
        summary: "좋은 코드를 작성하는 방법",
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        _count: { posts: 3 },
      },
      {
        id: "book-2",
        title: "리팩터링",
        author: "마틴 파울러",
        slug: "refactoring",
        coverImage: "https://example.com/refactoring.jpg",
        readAt: new Date("2024-01-10"),
        summary: "코드 개선 기법",
        createdAt: new Date("2024-01-05"),
        updatedAt: new Date("2024-01-05"),
        _count: { posts: 2 },
      },
    ];

    mockPrisma.book.findMany.mockResolvedValue(mockBooks);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveLength(2);
    expect(data[0].title).toBe("클린 코드");
    expect(data[0]._count.posts).toBe(3);
    expect(data[1].title).toBe("리팩터링");
    expect(data[1]._count.posts).toBe(2);

    // Verify Prisma was called with correct arguments
    expect(mockPrisma.book.findMany).toHaveBeenCalledWith({
      include: {
        _count: {
          select: { posts: true },
        },
      },
      orderBy: { finishedAt: "desc" },
    });
  });

  it("빈 목록을 반환한다", async () => {
    mockPrisma.book.findMany.mockResolvedValue([]);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual([]);
    expect(mockPrisma.book.findMany).toHaveBeenCalled();
  });

  it("Firestore가 활성화되면 책 목록과 게시글 수를 Firestore에서 조회한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreBookList.mockResolvedValue([
      {
        id: "book-1",
        title: "클린 코드",
        author: "로버트 C. 마틴",
        slug: "clean-code",
        coverImage: null,
        startedAt: null,
        finishedAt: null,
        summary: null,
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        _count: { posts: 3 },
      },
    ]);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data[0]._count.posts).toBe(3);
    expect(mockGetFirestoreBookList).toHaveBeenCalledWith(firestore);
    expect(mockPrisma.book.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/books", () => {
  beforeEach(() => {
    resetPrismaMocks();
    resetFirestoreMocks();
    mockGetAuthUser.mockReset();
  });

  it("인증된 사용자가 책을 생성한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.book.findUnique.mockResolvedValue(null); // slug not exists
    mockPrisma.book.create.mockResolvedValue({
      id: "book-1",
      title: "Clean Code",
      author: "Robert Martin",
      slug: "clean-code",
      coverImage: null,
      readAt: null,
      summary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const request = createPostRequest({
      title: "Clean Code",
      author: "Robert Martin",
    });
    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.title).toBe("Clean Code");
    expect(data.slug).toBe("clean-code");
    expect(mockSyncFirestoreBookFromPrisma).toHaveBeenCalledWith("book-1");
  });

  it("인증되지 않은 사용자는 401을 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const request = createPostRequest({ title: "Test" });
    const response = await POST(request);

    expect(response.status).toBe(401);
  });

  it("Firestore가 활성화되면 새 책을 Firestore에 직접 저장한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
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
      createdAt: new Date("2026-08-01"),
      updatedAt: new Date("2026-08-01"),
    });

    const response = await POST(createPostRequest({ title: "Clean Code", author: "Robert Martin" }));

    expect(response.status).toBe(201);
    expect(mockCreateFirestoreBook).toHaveBeenCalledWith(firestore, {
      title: "Clean Code",
      author: "Robert Martin",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
    });
    expect(mockPrisma.book.create).not.toHaveBeenCalled();
    expect(mockSyncFirestoreBookFromPrisma).not.toHaveBeenCalled();
    expect(mockRevalidatePath).toHaveBeenCalledWith("/books");
  });

  it("title 없이 요청 시 400을 받는다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);

    const request = createPostRequest({ author: "Test Author" });
    const response = await POST(request);

    expect(response.status).toBe(400);
  });
});

// Helper functions for [id] endpoint tests
function createGetByIdRequest(id: string): NextRequest {
  return new NextRequest(new URL(`/api/books/${id}`, "http://localhost:3000"), {
    method: "GET",
  });
}

function createPutRequest(id: string, body: object): NextRequest {
  return new NextRequest(new URL(`/api/books/${id}`, "http://localhost:3000"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function createDeleteRequest(id: string): NextRequest {
  return new NextRequest(new URL(`/api/books/${id}`, "http://localhost:3000"), {
    method: "DELETE",
  });
}

describe("GET /api/books/[id]", () => {
  beforeEach(() => {
    resetPrismaMocks();
    resetFirestoreMocks();
  });

  it("책 상세를 성공적으로 조회한다", async () => {
    const mockBook = {
      id: "book-1",
      title: "클린 코드",
      author: "로버트 C. 마틴",
      slug: "clean-code",
      coverImage: "https://example.com/clean-code.jpg",
      readAt: new Date("2024-01-15"),
      summary: "좋은 코드를 작성하는 방법",
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-01-01"),
      posts: [
        { id: "post-1", title: "Chapter 1" },
        { id: "post-2", title: "Chapter 2" },
      ],
    };

    mockPrisma.book.findUnique.mockResolvedValue(mockBook);

    const { GET: GET_BY_ID } = await import("@/app/api/books/[id]/route");
    const response = await GET_BY_ID(createGetByIdRequest("book-1"), {
      params: Promise.resolve({ id: "book-1" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.title).toBe("클린 코드");
    expect(data.posts).toHaveLength(2);
    expect(mockPrisma.book.findUnique).toHaveBeenCalledWith({
      where: { id: "book-1" },
      include: { posts: true },
    });
  });

  it("존재하지 않는 책은 404를 반환한다", async () => {
    mockPrisma.book.findUnique.mockResolvedValue(null);

    const { GET: GET_BY_ID } = await import("@/app/api/books/[id]/route");
    const response = await GET_BY_ID(createGetByIdRequest("nonexistent"), {
      params: Promise.resolve({ id: "nonexistent" }),
    });

    expect(response.status).toBe(404);
  });

  it("Firestore가 활성화되면 책 수정이 Prisma를 거치지 않는다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockUpdateFirestoreBook.mockResolvedValue({
      id: "book-1",
      title: "New Title",
      author: "New Author",
      slug: "old-title",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
      createdAt: new Date("2026-08-01"),
      updatedAt: new Date("2026-08-02"),
    });

    const { PUT } = await import("@/app/api/books/[id]/route");
    const response = await PUT(createPutRequest("book-1", { title: "New Title", author: "New Author" }), {
      params: Promise.resolve({ id: "book-1" }),
    });

    expect(response.status).toBe(200);
    expect(mockUpdateFirestoreBook).toHaveBeenCalledWith(firestore, "book-1", {
      title: "New Title",
      author: "New Author",
      coverImage: undefined,
      startedAt: null,
      finishedAt: null,
      summary: undefined,
    });
    expect(mockPrisma.book.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.book.update).not.toHaveBeenCalled();
  });

  it("Firestore가 활성화되면 책 상세를 Firestore에서 조회한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreBookById.mockResolvedValue({
      id: "book-1",
      title: "클린 코드",
      author: "로버트 C. 마틴",
      slug: "clean-code",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-01-01"),
      posts: [{ id: "post-1", title: "Chapter 1" }],
    });

    const { GET: GET_BY_ID } = await import("@/app/api/books/[id]/route");
    const response = await GET_BY_ID(createGetByIdRequest("book-1"), { params: Promise.resolve({ id: "book-1" }) });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.posts).toHaveLength(1);
    expect(mockGetFirestoreBookById).toHaveBeenCalledWith(firestore, "book-1");
    expect(mockPrisma.book.findUnique).not.toHaveBeenCalled();
  });
});

describe("PUT /api/books/[id]", () => {
  beforeEach(() => {
    resetPrismaMocks();
    resetFirestoreMocks();
    mockGetAuthUser.mockReset();
  });

  it("인증된 사용자가 책을 수정한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.book.findUnique.mockResolvedValue({
      id: "book-1",
      title: "Old Title",
      author: "Old Author",
      slug: "old-title",
      coverImage: null,
      readAt: null,
      summary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockPrisma.book.update.mockResolvedValue({
      id: "book-1",
      title: "New Title",
      author: "New Author",
      slug: "old-title", // slug is immutable
      coverImage: "https://example.com/cover.jpg",
      readAt: new Date("2024-01-15"),
      summary: "Updated summary",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { PUT } = await import("@/app/api/books/[id]/route");
    const request = createPutRequest("book-1", {
      title: "New Title",
      author: "New Author",
      coverImage: "https://example.com/cover.jpg",
      readAt: "2024-01-15",
      summary: "Updated summary",
    });
    const response = await PUT(request, { params: Promise.resolve({ id: "book-1" }) });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.title).toBe("New Title");
    expect(data.author).toBe("New Author");
    expect(mockSyncFirestoreBookFromPrisma).toHaveBeenCalledWith("book-1");
  });

  it("인증되지 않은 사용자는 401을 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const { PUT } = await import("@/app/api/books/[id]/route");
    const request = createPutRequest("book-1", { title: "Test" });
    const response = await PUT(request, { params: Promise.resolve({ id: "book-1" }) });

    expect(response.status).toBe(401);
  });

  it("존재하지 않는 책은 404를 반환한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.book.findUnique.mockResolvedValue(null);

    const { PUT } = await import("@/app/api/books/[id]/route");
    const request = createPutRequest("nonexistent", { title: "Test" });
    const response = await PUT(request, { params: Promise.resolve({ id: "nonexistent" }) });

    expect(response.status).toBe(404);
  });

  it("Firestore가 활성화되면 책과 관계를 Firestore에서 삭제한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockDeleteFirestoreBook.mockResolvedValue(true);

    const { DELETE } = await import("@/app/api/books/[id]/route");
    const response = await DELETE(createDeleteRequest("book-1"), { params: Promise.resolve({ id: "book-1" }) });

    expect(response.status).toBe(204);
    expect(mockDeleteFirestoreBook).toHaveBeenCalledWith(firestore, "book-1");
    expect(mockPrisma.book.delete).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/books/[id]", () => {
  beforeEach(() => {
    resetPrismaMocks();
    resetFirestoreMocks();
    mockGetAuthUser.mockReset();
  });

  it("인증된 사용자가 책을 삭제한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.book.findUnique.mockResolvedValue({
      id: "book-1",
      title: "Test Book",
      author: "Test Author",
      slug: "test-book",
      coverImage: null,
      readAt: null,
      summary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    mockPrisma.book.delete.mockResolvedValue({
      id: "book-1",
      title: "Test Book",
      author: "Test Author",
      slug: "test-book",
      coverImage: null,
      readAt: null,
      summary: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { DELETE } = await import("@/app/api/books/[id]/route");
    const request = createDeleteRequest("book-1");
    const response = await DELETE(request, { params: Promise.resolve({ id: "book-1" }) });

    expect(response.status).toBe(204);
    expect(mockPrisma.book.delete).toHaveBeenCalledWith({
      where: { id: "book-1" },
    });
    expect(mockSyncFirestoreBookFromPrisma).toHaveBeenCalledWith("book-1");
  });

  it("인증되지 않은 사용자는 401을 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const { DELETE } = await import("@/app/api/books/[id]/route");
    const request = createDeleteRequest("book-1");
    const response = await DELETE(request, { params: Promise.resolve({ id: "book-1" }) });

    expect(response.status).toBe(401);
  });

  it("존재하지 않는 책은 404를 반환한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.book.findUnique.mockResolvedValue(null);

    const { DELETE } = await import("@/app/api/books/[id]/route");
    const request = createDeleteRequest("nonexistent");
    const response = await DELETE(request, { params: Promise.resolve({ id: "nonexistent" }) });

    expect(response.status).toBe(404);
  });
});
