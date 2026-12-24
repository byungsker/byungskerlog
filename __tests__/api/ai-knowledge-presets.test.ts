import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockPrisma = vi.hoisted(() => ({
  aIKnowledgePreset: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
  aIKnowledgeReference: {
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));
const mockFirestore = {};
const mockGetAdminFirestore = vi.hoisted(() => vi.fn());
const mockIsFirestoreContentBackendEnabled = vi.hoisted(() => vi.fn(() => false));
const mockGetFirestoreAiKnowledgePresets = vi.hoisted(() => vi.fn());
const mockGetFirestoreAiKnowledgePreset = vi.hoisted(() => vi.fn());
const mockCreateFirestoreAiKnowledgePreset = vi.hoisted(() => vi.fn());
const mockUpdateFirestoreAiKnowledgePreset = vi.hoisted(() => vi.fn());
const mockDeleteFirestoreAiKnowledgePreset = vi.hoisted(() => vi.fn());
const mockGetFirestoreAiKnowledgeReferencesForPreset = vi.hoisted(() => vi.fn());
const mockCreateFirestoreAiKnowledgeReference = vi.hoisted(() => vi.fn());
const mockUpdateFirestoreAiKnowledgeReference = vi.hoisted(() => vi.fn());
const mockDeleteFirestoreAiKnowledgeReference = vi.hoisted(() => vi.fn());
const mockGenerateText = vi.hoisted(() => vi.fn());
const mockOpenai = vi.hoisted(() => vi.fn());
const mockCheckRateLimit = vi.hoisted(() => vi.fn());

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/firebase/admin", () => ({
  getAdminFirestore: mockGetAdminFirestore,
  isFirestoreContentBackendEnabled: mockIsFirestoreContentBackendEnabled,
}));
vi.mock("@/lib/firebase/firestore-admin-content", () => ({
  getFirestoreAiKnowledgePresets: mockGetFirestoreAiKnowledgePresets,
  getFirestoreAiKnowledgePreset: mockGetFirestoreAiKnowledgePreset,
  createFirestoreAiKnowledgePreset: mockCreateFirestoreAiKnowledgePreset,
  updateFirestoreAiKnowledgePreset: mockUpdateFirestoreAiKnowledgePreset,
  deleteFirestoreAiKnowledgePreset: mockDeleteFirestoreAiKnowledgePreset,
  getFirestoreAiKnowledgeReferencesForPreset: mockGetFirestoreAiKnowledgeReferencesForPreset,
  createFirestoreAiKnowledgeReference: mockCreateFirestoreAiKnowledgeReference,
  updateFirestoreAiKnowledgeReference: mockUpdateFirestoreAiKnowledgeReference,
  deleteFirestoreAiKnowledgeReference: mockDeleteFirestoreAiKnowledgeReference,
}));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: mockCheckRateLimit }));
vi.mock("ai", () => ({ generateText: mockGenerateText }));
vi.mock("@ai-sdk/openai", () => ({ openai: mockOpenai }));

import { GET as getPresets, POST as createPreset } from "@/app/api/ai-knowledge-presets/route";
import {
  DELETE as deletePreset,
  GET as getPreset,
  PATCH as updatePreset,
} from "@/app/api/ai-knowledge-presets/[id]/route";
import { GET as getReferences, POST as createReference } from "@/app/api/ai-knowledge-presets/[id]/references/route";
import {
  DELETE as deleteReference,
  PATCH as updateReference,
} from "@/app/api/ai-knowledge-presets/[id]/references/[refId]/route";
import { POST as convertSocial } from "@/app/api/ai/convert-social/route";
import { getAuthUser } from "@/lib/auth";

const mockGetAuthUser = vi.mocked(getAuthUser);

function createRequest(path: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

describe("Firestore AI knowledge preset APIs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminFirestore.mockReturnValue(mockFirestore);
    mockIsFirestoreContentBackendEnabled.mockReturnValue(true);
    mockGetAuthUser.mockResolvedValue({ id: "admin-1" } as Awaited<ReturnType<typeof getAuthUser>>);
    mockCheckRateLimit.mockReturnValue({ allowed: true, resetTime: Date.now() + 60_000 });
    mockGenerateText.mockResolvedValue({ text: "변환 결과" });
    mockOpenai.mockReturnValue("gpt-model");
  });

  it("lists and creates presets through Firestore", async () => {
    mockGetFirestoreAiKnowledgePresets.mockResolvedValue([{ id: "preset-1", name: "기본", references: [] }]);
    mockCreateFirestoreAiKnowledgePreset.mockResolvedValue({ id: "preset-2", name: "새 preset", references: [] });

    const listResponse = await getPresets();
    const createResponse = await createPreset(
      createRequest("/api/ai-knowledge-presets", "POST", { name: "새 preset", instruction: "지침" })
    );

    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject([{ id: "preset-1", name: "기본" }]);
    expect(createResponse.status).toBe(201);
    expect(await createResponse.json()).toMatchObject({ id: "preset-2", name: "새 preset" });
    expect(mockGetFirestoreAiKnowledgePresets).toHaveBeenCalledWith(mockFirestore);
    expect(mockCreateFirestoreAiKnowledgePreset).toHaveBeenCalledWith(mockFirestore, {
      name: "새 preset",
      instruction: "지침",
    });
    expect(mockPrisma.aIKnowledgePreset.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgePreset.create).not.toHaveBeenCalled();
  });

  it("reads, updates, and deletes presets through Firestore", async () => {
    mockGetFirestoreAiKnowledgePreset.mockResolvedValue({ id: "preset-1", name: "기본", references: [] });
    mockUpdateFirestoreAiKnowledgePreset.mockResolvedValue({ id: "preset-1", name: "수정", references: [] });
    mockDeleteFirestoreAiKnowledgePreset.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const readResponse = await getPreset(createRequest("/api/ai-knowledge-presets/preset-1", "GET"), {
      params: Promise.resolve({ id: "preset-1" }),
    });
    const patchResponse = await updatePreset(
      createRequest("/api/ai-knowledge-presets/preset-1", "PATCH", { name: "수정" }),
      { params: Promise.resolve({ id: "preset-1" }) }
    );
    const missingDeleteResponse = await deletePreset(createRequest("/api/ai-knowledge-presets/missing", "DELETE"), {
      params: Promise.resolve({ id: "missing" }),
    });
    const deleteResponse = await deletePreset(createRequest("/api/ai-knowledge-presets/preset-1", "DELETE"), {
      params: Promise.resolve({ id: "preset-1" }),
    });

    expect(readResponse.status).toBe(200);
    expect(patchResponse.status).toBe(200);
    expect(mockUpdateFirestoreAiKnowledgePreset).toHaveBeenCalledWith(mockFirestore, "preset-1", { name: "수정" });
    expect(missingDeleteResponse.status).toBe(404);
    expect(deleteResponse.status).toBe(200);
    expect(await deleteResponse.json()).toEqual({ message: "Preset deleted successfully" });
    expect(mockPrisma.aIKnowledgePreset.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgePreset.update).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgePreset.delete).not.toHaveBeenCalled();
  });

  it("lists and creates references under their preset", async () => {
    mockGetFirestoreAiKnowledgeReferencesForPreset.mockResolvedValue([{ id: "ref-1", presetId: "preset-1" }]);
    mockCreateFirestoreAiKnowledgeReference.mockResolvedValue({ id: "ref-2", presetId: "preset-1" });

    const listResponse = await getReferences(createRequest("/api/ai-knowledge-presets/preset-1/references", "GET"), {
      params: Promise.resolve({ id: "preset-1" }),
    });
    const createResponse = await createReference(
      createRequest("/api/ai-knowledge-presets/preset-1/references", "POST", { title: "참고", content: "내용" }),
      { params: Promise.resolve({ id: "preset-1" }) }
    );

    expect(listResponse.status).toBe(200);
    expect(await listResponse.json()).toMatchObject([{ id: "ref-1" }]);
    expect(createResponse.status).toBe(201);
    expect(mockCreateFirestoreAiKnowledgeReference).toHaveBeenCalledWith(mockFirestore, "preset-1", {
      title: "참고",
      content: "내용",
    });
    expect(mockPrisma.aIKnowledgeReference.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgeReference.create).not.toHaveBeenCalled();
  });

  it("updates and deletes references through their nested Firestore paths", async () => {
    mockUpdateFirestoreAiKnowledgeReference.mockResolvedValue({ id: "ref-1", title: "수정", presetId: "preset-1" });
    mockDeleteFirestoreAiKnowledgeReference.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const patchResponse = await updateReference(
      createRequest("/api/ai-knowledge-presets/preset-1/references/ref-1", "PATCH", { title: "수정" }),
      { params: Promise.resolve({ id: "preset-1", refId: "ref-1" }) }
    );
    const missingDeleteResponse = await deleteReference(
      createRequest("/api/ai-knowledge-presets/preset-1/references/missing", "DELETE"),
      { params: Promise.resolve({ id: "preset-1", refId: "missing" }) }
    );
    const deleteResponse = await deleteReference(
      createRequest("/api/ai-knowledge-presets/preset-1/references/ref-1", "DELETE"),
      { params: Promise.resolve({ id: "preset-1", refId: "ref-1" }) }
    );

    expect(patchResponse.status).toBe(200);
    expect(mockUpdateFirestoreAiKnowledgeReference).toHaveBeenCalledWith(mockFirestore, "preset-1", "ref-1", {
      title: "수정",
    });
    expect(missingDeleteResponse.status).toBe(404);
    expect(deleteResponse.status).toBe(200);
    expect(await deleteResponse.json()).toEqual({ message: "Reference deleted successfully" });
    expect(mockPrisma.aIKnowledgeReference.update).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgeReference.delete).not.toHaveBeenCalled();
  });

  it("uses the Firestore preset and records lastUsedAt before converting social content", async () => {
    mockGetFirestoreAiKnowledgePreset.mockResolvedValue({
      id: "preset-1",
      instruction: "간결한 어조",
      references: [{ title: "예시", content: "문체", presetId: "preset-1" }],
    });
    mockUpdateFirestoreAiKnowledgePreset.mockResolvedValue({ id: "preset-1" });

    const response = await convertSocial(
      createRequest("/api/ai/convert-social", "POST", {
        content: "본문",
        title: "제목",
        platform: "linkedin",
        presetId: "preset-1",
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { linkedin: "변환 결과" } });
    expect(mockGetFirestoreAiKnowledgePreset).toHaveBeenCalledWith(mockFirestore, "preset-1");
    expect(mockUpdateFirestoreAiKnowledgePreset).toHaveBeenCalledWith(mockFirestore, "preset-1", {
      lastUsedAt: expect.any(Date),
    });
    expect(mockPrisma.aIKnowledgePreset.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.aIKnowledgePreset.update).not.toHaveBeenCalled();
  });
});
