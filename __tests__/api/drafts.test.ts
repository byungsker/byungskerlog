import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreContentBackendEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestoreDrafts = vi.hoisted(() => vi.fn());
const mockCreateFirestoreDraft = vi.hoisted(() => vi.fn());
const mockGetFirestoreDraft = vi.hoisted(() => vi.fn());
const mockUpdateFirestoreDraft = vi.hoisted(() => vi.fn());
const mockDeleteFirestoreDraft = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreContentBackendEnabled: mockIsFirestoreContentBackendEnabled,
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  getFirestoreDrafts: mockGetFirestoreDrafts,
  createFirestoreDraft: mockCreateFirestoreDraft,
  getFirestoreDraft: mockGetFirestoreDraft,
  updateFirestoreDraft: mockUpdateFirestoreDraft,
  deleteFirestoreDraft: mockDeleteFirestoreDraft,
}));

vi.mock("@/lib/auth", () => ({
  getAuthUser: vi.fn(),
}));

import { GET, POST } from "@/app/api/drafts/route";
import { DELETE, GET as getDraft, PATCH } from "@/app/api/drafts/[id]/route";
import { getAuthUser } from "@/lib/auth";

const mockGetAuthUser = vi.mocked(getAuthUser);

function createPostRequest(body: object): Request {
  return new Request("http://localhost:3000/api/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("GET /api/drafts", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockGetAdminFirestore.mockReset().mockReturnValue({});
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestoreDrafts.mockReset();
    mockCreateFirestoreDraft.mockReset();
    mockGetFirestoreDraft.mockReset();
    mockUpdateFirestoreDraft.mockReset();
    mockDeleteFirestoreDraft.mockReset();
  });

  it("인증된 사용자의 임시저장 목록을 조회한다", async () => {
    const mockDrafts = [
      {
        id: "draft-1",
        title: "임시저장 글",
        content: "내용",
        authorId: "user-1",
        createdAt: new Date("2024-01-01"),
        updatedAt: new Date("2024-01-01"),
      },
    ];

    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockGetFirestoreDrafts.mockResolvedValue(mockDrafts);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data).toHaveLength(1);
    expect(data[0].title).toBe("임시저장 글");
    expect(mockGetFirestoreDrafts).toHaveBeenCalledWith({}, "user-1");
  });

  it("인증되지 않은 사용자는 401 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const response = await GET();
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.code).toBe("UNAUTHORIZED");
  });
});

describe("POST /api/drafts", () => {
  beforeEach(() => {
    resetPrismaMocks();
    mockGetAuthUser.mockReset();
    mockGetAdminFirestore.mockReset().mockReturnValue({});
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(false);
    mockGetFirestoreDrafts.mockReset();
    mockCreateFirestoreDraft.mockReset();
    mockGetFirestoreDraft.mockReset();
    mockUpdateFirestoreDraft.mockReset();
    mockDeleteFirestoreDraft.mockReset();
  });

  it("인증된 사용자가 임시저장을 생성할 수 있다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCreateFirestoreDraft.mockResolvedValue({
      id: "new-draft",
      title: "새 임시저장",
      content: "내용",
      authorId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const request = createPostRequest({
      title: "새 임시저장",
      content: "내용",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.title).toBe("새 임시저장");
    expect(mockCreateFirestoreDraft).toHaveBeenCalledWith({}, {
      title: "새 임시저장",
      content: "내용",
      authorId: "user-1",
      tags: undefined,
    });
  });

  it("인증되지 않은 사용자는 401 에러를 받는다", async () => {
    mockGetAuthUser.mockResolvedValue(null);

    const request = createPostRequest({
      title: "새 임시저장",
      content: "내용",
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(401);
    expect(data.code).toBe("UNAUTHORIZED");
  });

  it("빈 body로도 임시저장을 생성할 수 있다", async () => {
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCreateFirestoreDraft.mockResolvedValue({
      id: "new-draft",
      title: "",
      content: "",
      authorId: "user-1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const request = createPostRequest({});

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(data.title).toBe("");
  });

  it("Firestore가 활성화되면 임시저장 목록과 생성이 Firestore를 사용한다", async () => {
    const firestore = {};
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockGetFirestoreDrafts.mockResolvedValue([{ id: "draft-1", title: "Firestore 초안", authorId: "user-1" }]);
    mockCreateFirestoreDraft.mockResolvedValue({
      id: "draft-2",
      title: "새 초안",
      content: "본문",
      authorId: "user-1",
    });

    const listResponse = await GET();
    const createResponse = await POST(createPostRequest({ title: "새 초안", content: "본문", tags: ["React"] }));

    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject([{ id: "draft-1", title: "Firestore 초안" }]);
    expect(createResponse.status).toBe(201);
    expect(await createResponse.json()).toMatchObject({ id: "draft-2", title: "새 초안" });
    expect(mockGetFirestoreDrafts).toHaveBeenCalledWith(firestore, "user-1");
    expect(mockCreateFirestoreDraft).toHaveBeenCalledWith(firestore, {
      title: "새 초안",
      content: "본문",
      authorId: "user-1",
      tags: ["React"],
    });
    expect(mockPrisma.draft.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.draft.create).not.toHaveBeenCalled();
  });

  it("Firestore 임시저장 상세, 수정, 삭제는 작성자 소유권을 확인한다", async () => {
    const firestore = {};
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockGetFirestoreDraft.mockResolvedValue({ id: "draft-1", title: "초안", content: "본문", authorId: "user-1" });
    mockUpdateFirestoreDraft.mockResolvedValue({ id: "draft-1", title: "수정", content: "본문", authorId: "user-1" });
    mockDeleteFirestoreDraft.mockResolvedValue(true);

    const getResponse = await getDraft(new Request("http://localhost:3000/api/drafts/draft-1"), {
      params: Promise.resolve({ id: "draft-1" }),
    });
    const patchResponse = await PATCH(
      new Request("http://localhost:3000/api/drafts/draft-1", {
        method: "PATCH",
        body: JSON.stringify({ title: "수정", tags: [] }),
      }),
      { params: Promise.resolve({ id: "draft-1" }) }
    );
    const deleteResponse = await DELETE(new Request("http://localhost:3000/api/drafts/draft-1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "draft-1" }),
    });

    expect(getResponse.status).toBe(200);
    expect(patchResponse.status).toBe(200);
    expect(deleteResponse.status).toBe(200);
    expect(mockUpdateFirestoreDraft).toHaveBeenCalledWith(firestore, "draft-1", { title: "수정", tags: [] });
    expect(mockDeleteFirestoreDraft).toHaveBeenCalledWith(firestore, "draft-1");
    expect(mockPrisma.draft.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.draft.update).not.toHaveBeenCalled();
    expect(mockPrisma.draft.delete).not.toHaveBeenCalled();
  });

  it("Firestore 임시저장은 다른 사용자가 읽거나 수정할 수 없다", async () => {
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAuthUser.mockResolvedValue({ id: "user-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockGetFirestoreDraft.mockResolvedValue({ id: "draft-1", title: "비공개", content: "본문", authorId: "user-2" });

    const response = await PATCH(
      new Request("http://localhost:3000/api/drafts/draft-1", {
        method: "PATCH",
        body: JSON.stringify({ title: "탈취" }),
      }),
      { params: Promise.resolve({ id: "draft-1" }) }
    );

    expect(response.status).toBe(403);
    expect(mockUpdateFirestoreDraft).not.toHaveBeenCalled();
  });
});
