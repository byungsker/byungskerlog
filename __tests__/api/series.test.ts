import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(),
}));

vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: vi.fn(),
  isFirestoreContentBackendEnabled: vi.fn(),
  isFirestoreContentSyncEnabled: vi.fn(() => false),
}));

vi.mock("@/lib/firebase/firestore-content", () => ({
  getFirestoreSeriesList: vi.fn(),
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  createFirestoreSeries: vi.fn(),
  updateFirestoreSeries: vi.fn(),
  deleteFirestoreSeries: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { GET, POST } from "@/app/api/series/route";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreSeriesList } from "@/lib/firebase/firestore-content";
import {
  createFirestoreSeries,
  deleteFirestoreSeries,
  updateFirestoreSeries,
} from "@/lib/firebase/firestore-admin-content";

const mockGetAuthUser = vi.mocked(getAuthUser);
const mockGetAdminFirestore = vi.mocked(getAdminFirestore);
const mockIsFirestoreContentBackendEnabled = vi.mocked(isFirestoreContentBackendEnabled);
const mockGetFirestoreSeriesList = vi.mocked(getFirestoreSeriesList);
const mockCreateFirestoreSeries = vi.mocked(createFirestoreSeries);
const mockUpdateFirestoreSeries = vi.mocked(updateFirestoreSeries);
const mockDeleteFirestoreSeries = vi.mocked(deleteFirestoreSeries);
const mockRevalidatePath = vi.mocked(revalidatePath);

function createPostRequest(body: object): NextRequest {
  return new NextRequest(new URL("/api/series", "http://localhost:3000"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /api/series", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestoreSeriesList.mockReset();
  });

  it("시리즈 목록을 성공적으로 조회한다", async () => {
    const mockSeries = [
      {
        id: "series-1",
        name: "React 시리즈",
        slug: "react-series",
        description: "React 관련 글",
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        _count: { posts: 5 },
      },
    ];

    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreSeriesList.mockResolvedValue(mockSeries as never);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveLength(1);
    expect(data[0].name).toBe("React 시리즈");
    expect(data[0]._count.posts).toBe(5);
    expect(mockGetFirestoreSeriesList).toHaveBeenCalledWith(firestore);
  });

  it("Firestore content backend가 활성화되면 Firestore에서 시리즈 목록을 조회한다", async () => {
    const mockSeries = [
      {
        id: "series-1",
        name: "React 시리즈",
        slug: "react-series",
        description: "React 관련 글",
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
        _count: { posts: 5 },
      },
    ];
    const firestore = {} as ReturnType<typeof getAdminFirestore>;

    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreSeriesList.mockResolvedValue(mockSeries);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toEqual([
      {
        ...mockSeries[0],
        createdAt: mockSeries[0].createdAt.toISOString(),
        updatedAt: mockSeries[0].updatedAt.toISOString(),
      },
    ]);
    expect(mockGetFirestoreSeriesList).toHaveBeenCalledWith(firestore);
    expect(mockPrisma.series.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/series", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockGetAdminFirestore.mockReset();
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockCreateFirestoreSeries.mockReset();
    mockUpdateFirestoreSeries.mockReset();
    mockDeleteFirestoreSeries.mockReset();
    mockRevalidatePath.mockReset();
  });

  it("인증된 사용자가 시리즈를 생성할 수 있다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCreateFirestoreSeries.mockResolvedValue({
      id: "new-series",
      name: "새 시리즈",
      slug: "new-series",
      description: "설명",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const request = createPostRequest({
      name: "새 시리즈",
      description: "설명",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.name).toBe("새 시리즈");
    expect(mockCreateFirestoreSeries).toHaveBeenCalledWith(firestore, {
      name: "새 시리즈",
      slug: "새-시리즈",
      description: "설명",
    });
  });

  it("인증되지 않은 사용자는 401 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const request = createPostRequest({
      name: "새 시리즈",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.code).toBe("UNAUTHORIZED");
  });

  it("name이 없으면 400 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);

    const request = createPostRequest({
      description: "설명만",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.code).toBe("VALIDATION_ERROR");
  });

  it("중복된 시리즈 이름은 409 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockPrisma.series.create.mockRejectedValue({ code: "P2002" });

    const request = createPostRequest({
      name: "중복 시리즈",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(409);
    expect(data.code).toBe("DUPLICATE_ENTRY");
  });

  it("Firestore가 활성화되면 시리즈를 직접 생성하고 slug 중복을 반환한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCreateFirestoreSeries.mockResolvedValueOnce({
      id: "series-1",
      name: "새 시리즈",
      slug: "새-시리즈",
      description: null,
      createdAt: new Date("2026-08-01"),
      updatedAt: new Date("2026-08-01"),
    });

    const response = await POST(createPostRequest({ name: "새 시리즈" }));

    expect(response.status).toBe(201);
    expect(mockCreateFirestoreSeries).toHaveBeenCalledWith(firestore, {
      name: "새 시리즈",
      slug: "새-시리즈",
      description: null,
    });
    expect(mockPrisma.series.create).not.toHaveBeenCalled();
    expect(mockRevalidatePath).toHaveBeenCalledWith("/series");

    mockCreateFirestoreSeries.mockResolvedValueOnce(null);
    const duplicateResponse = await POST(createPostRequest({ name: "새 시리즈" }));
    expect(duplicateResponse.status).toBe(409);
  });

  it("Firestore가 활성화되면 시리즈 수정과 삭제를 Prisma 없이 처리한다", async () => {
    const firestore = {} as ReturnType<typeof getAdminFirestore>;
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockUpdateFirestoreSeries.mockResolvedValue({
      id: "series-1",
      name: "수정한 시리즈",
      slug: "old-series",
      description: "설명",
      createdAt: new Date("2026-08-01"),
      updatedAt: new Date("2026-08-02"),
    });
    mockDeleteFirestoreSeries.mockResolvedValue(true);

    const { DELETE, PATCH } = await import("@/app/api/series/[id]/route");
    const patchResponse = await PATCH(createPostRequest({ name: "수정한 시리즈" }), {
      params: Promise.resolve({ id: "series-1" }),
    });
    const deleteResponse = await DELETE(createPostRequest({}), { params: Promise.resolve({ id: "series-1" }) });

    expect(patchResponse.status).toBe(200);
    expect(deleteResponse.status).toBe(200);
    expect(mockUpdateFirestoreSeries).toHaveBeenCalledWith(firestore, "series-1", { name: "수정한 시리즈" });
    expect(mockDeleteFirestoreSeries).toHaveBeenCalledWith(firestore, "series-1");
    expect(mockPrisma.series.update).not.toHaveBeenCalled();
    expect(mockPrisma.series.delete).not.toHaveBeenCalled();
  });
});
