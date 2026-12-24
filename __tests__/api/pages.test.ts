import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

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
  getFirestorePageBySlug: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-content-sync", () => ({
  syncFirestorePageFromPrisma: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  upsertFirestorePageBySlug: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { GET, PUT } from "@/app/api/pages/[slug]/route";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestorePageBySlug } from "@/lib/firebase/firestore-content";
import { syncFirestorePageFromPrisma } from "@/lib/firebase/firestore-content-sync";
import { upsertFirestorePageBySlug } from "@/lib/firebase/firestore-admin-content";
import { revalidatePath } from "next/cache";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestorePageBySlug = vi.mocked(getFirestorePageBySlug);
const mockSyncFirestorePageFromPrisma = vi.mocked(syncFirestorePageFromPrisma);
const mockUpsertFirestorePageBySlug = vi.mocked(upsertFirestorePageBySlug);
const mockRevalidatePath = vi.mocked(revalidatePath);

function createRequest(path: string, method: "GET" | "PUT", body?: object): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
}

describe("/api/pages/[slug]", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestorePageBySlug.mockReset();
    mockSyncFirestorePageFromPrisma.mockReset();
    mockUpsertFirestorePageBySlug.mockReset();
    mockRevalidatePath.mockReset();
  });

  it("Firestore가 활성화되면 페이지를 Firestore에서 조회한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePageBySlug.mockResolvedValue({
      id: "page-1",
      slug: "about",
      title: "소개",
      content: "본문",
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-01-01"),
    });

    const response = await GET(createRequest("/api/pages/about", "GET"), {
      params: Promise.resolve({ slug: "about" }),
    });
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.content).toBe("본문");
    expect(mockGetFirestorePageBySlug).toHaveBeenCalledWith(firestore, "about");
    expect(mockPrisma.page.findUnique).not.toHaveBeenCalled();
  });

  it("about 페이지가 없으면 Firestore에서 기본 문서를 만든다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestorePageBySlug.mockResolvedValue(null);
    mockUpsertFirestorePageBySlug.mockResolvedValue({
      id: "page-1",
      slug: "about",
      title: "About",
      content: "기본 소개",
      createdAt: new Date("2026-08-01"),
      updatedAt: new Date("2026-08-01"),
    });

    const response = await GET(createRequest("/api/pages/about", "GET"), {
      params: Promise.resolve({ slug: "about" }),
    });

    expect(response.status).toBe(200);
    expect(mockUpsertFirestorePageBySlug).toHaveBeenCalledWith(
      firestore,
      expect.objectContaining({ slug: "about", title: "About" })
    );
    expect(mockPrisma.page.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.page.create).not.toHaveBeenCalled();
  });

  it("페이지 수정 후 Firestore 문서를 동기화한다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.page.upsert.mockResolvedValue({
      id: "page-1",
      slug: "about",
      title: "소개",
      content: "변경된 본문",
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-02-01"),
    });

    const response = await PUT(createRequest("/api/pages/about", "PUT", { title: "소개", content: "변경된 본문" }), {
      params: Promise.resolve({ slug: "about" }),
    });

    expect(response.status).toBe(200);
    expect(mockSyncFirestorePageFromPrisma).toHaveBeenCalledWith("page-1");
  });

  it("Firestore가 활성화되면 페이지를 Firestore에서 직접 upsert한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockUpsertFirestorePageBySlug.mockResolvedValue({
      id: "page-1",
      slug: "about",
      title: "소개",
      content: "변경된 본문",
      createdAt: new Date("2024-01-01"),
      updatedAt: new Date("2024-02-01"),
    });

    const response = await PUT(createRequest("/api/pages/about", "PUT", { title: "소개", content: "변경된 본문" }), {
      params: Promise.resolve({ slug: "about" }),
    });

    expect(response.status).toBe(200);
    expect(mockUpsertFirestorePageBySlug).toHaveBeenCalledWith(firestore, {
      slug: "about",
      title: "소개",
      content: "변경된 본문",
    });
    expect(mockPrisma.page.upsert).not.toHaveBeenCalled();
    expect(mockSyncFirestorePageFromPrisma).not.toHaveBeenCalled();
  });
});
