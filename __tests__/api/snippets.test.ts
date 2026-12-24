import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockPrisma = vi.hoisted(() => ({
  customSnippet: {
    findMany: vi.fn(),
    aggregate: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreContentBackendEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestoreCustomSnippets = vi.hoisted(() => vi.fn());
const mockCreateFirestoreCustomSnippet = vi.hoisted(() => vi.fn());
const mockUpdateFirestoreCustomSnippet = vi.hoisted(() => vi.fn());
const mockDeleteFirestoreCustomSnippet = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreContentBackendEnabled: mockIsFirestoreContentBackendEnabled,
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  getFirestoreCustomSnippets: mockGetFirestoreCustomSnippets,
  createFirestoreCustomSnippet: mockCreateFirestoreCustomSnippet,
  updateFirestoreCustomSnippet: mockUpdateFirestoreCustomSnippet,
  deleteFirestoreCustomSnippet: mockDeleteFirestoreCustomSnippet,
}));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));

import { GET, POST } from "@/app/api/snippets/route";
import { DELETE, PATCH } from "@/app/api/snippets/[id]/route";
import { getAuthUser } from "@/lib/auth";

const mockGetAuthUser = vi.mocked(getAuthUser);

function createRequest(path: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("Firestore snippets API", () => {
  beforeEach(() => {
    for (const model of Object.values(mockPrisma.customSnippet)) model.mockReset();
    mockGetAdminFirestore.mockReset().mockReturnValue({});
    mockIsFirestoreContentBackendEnabled.mockReset().mockReturnValue(true);
    mockGetFirestoreCustomSnippets.mockReset();
    mockCreateFirestoreCustomSnippet.mockReset();
    mockUpdateFirestoreCustomSnippet.mockReset();
    mockDeleteFirestoreCustomSnippet.mockReset();
    mockGetAuthUser.mockReset().mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
  });

  it("lists and creates snippets through Firestore", async () => {
    const firestore = {};
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockGetFirestoreCustomSnippets.mockResolvedValue([{ id: "snippet-1", name: "서명", content: "본문", order: 1 }]);
    mockCreateFirestoreCustomSnippet.mockResolvedValue({
      id: "snippet-2",
      name: "CTA",
      content: "문의해 주세요",
      order: 2,
    });

    const listResponse = await GET();
    const createResponse = await POST(
      createRequest("/api/snippets", "POST", { name: "CTA", content: "문의해 주세요" })
    );

    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject([{ id: "snippet-1", name: "서명" }]);
    expect(createResponse.status).toBe(201);
    expect(await createResponse.json()).toMatchObject({ id: "snippet-2", name: "CTA" });
    expect(mockGetFirestoreCustomSnippets).toHaveBeenCalledWith(firestore);
    expect(mockCreateFirestoreCustomSnippet).toHaveBeenCalledWith(firestore, {
      name: "CTA",
      content: "문의해 주세요",
      shortcut: undefined,
      order: undefined,
    });
    expect(mockPrisma.customSnippet.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.customSnippet.create).not.toHaveBeenCalled();
  });

  it("updates and deletes snippets through Firestore with missing-document handling", async () => {
    const firestore = {};
    mockGetAdminFirestore.mockReturnValue(firestore);
    mockUpdateFirestoreCustomSnippet.mockResolvedValue({
      id: "snippet-1",
      name: "수정한 이름",
      content: "본문",
      shortcut: null,
      order: 4,
    });
    mockDeleteFirestoreCustomSnippet.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const patchResponse = await PATCH(createRequest("/api/snippets/snippet-1", "PATCH", { name: "수정한 이름" }), {
      params: Promise.resolve({ id: "snippet-1" }),
    });
    const missingDelete = await DELETE(createRequest("/api/snippets/missing", "DELETE"), {
      params: Promise.resolve({ id: "missing" }),
    });
    const deleteResponse = await DELETE(createRequest("/api/snippets/snippet-1", "DELETE"), {
      params: Promise.resolve({ id: "snippet-1" }),
    });

    expect(patchResponse.status).toBe(200);
    expect(await patchResponse.json()).toMatchObject({ name: "수정한 이름" });
    expect(mockUpdateFirestoreCustomSnippet).toHaveBeenCalledWith(firestore, "snippet-1", { name: "수정한 이름" });
    expect(missingDelete.status).toBe(404);
    expect(deleteResponse.status).toBe(200);
    expect(await deleteResponse.json()).toEqual({ message: "Snippet deleted successfully" });
    expect(mockDeleteFirestoreCustomSnippet).toHaveBeenNthCalledWith(1, firestore, "missing");
    expect(mockDeleteFirestoreCustomSnippet).toHaveBeenNthCalledWith(2, firestore, "snippet-1");
    expect(mockPrisma.customSnippet.update).not.toHaveBeenCalled();
    expect(mockPrisma.customSnippet.delete).not.toHaveBeenCalled();
  });
});
