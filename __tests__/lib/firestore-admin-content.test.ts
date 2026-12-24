import { describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import {
  createFirestoreCustomSnippet,
  deleteFirestoreCustomSnippet,
  getFirestoreCustomSnippets,
  updateFirestoreCustomSnippet,
} from "@/lib/firebase/firestore-admin-content";

describe("Firestore admin content", () => {
  it("lists snippets by order and assigns the next order when creating", async () => {
    const now = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const documents = [
      {
        id: "snippet-2",
        data: () => ({
          id: "snippet-2",
          name: "둘",
          content: "B",
          shortcut: null,
          order: 2,
          createdAt: now,
          updatedAt: now,
        }),
      },
      {
        id: "snippet-1",
        data: () => ({
          id: "snippet-1",
          name: "하나",
          content: "A",
          shortcut: "a",
          order: 1,
          createdAt: now,
          updatedAt: now,
        }),
      },
    ];
    const createReference = { id: "snippet-3", create: vi.fn() };
    const collection = {
      doc: vi.fn().mockReturnValue(createReference),
      orderBy: vi.fn().mockReturnValue({
        get: vi.fn().mockResolvedValue({ docs: documents }),
        limit: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue({ docs: [{ get: () => 2 }] }),
        }),
      }),
    };
    const firestore = { collection: vi.fn().mockReturnValue(collection) } as unknown as Firestore;

    const snippets = await getFirestoreCustomSnippets(firestore);
    const created = await createFirestoreCustomSnippet(firestore, { name: "셋", content: "C" });

    expect(snippets.map((snippet) => snippet.id)).toEqual(["snippet-2", "snippet-1"]);
    expect(collection.orderBy).toHaveBeenNthCalledWith(1, "order", "asc");
    expect(created).toMatchObject({ id: "snippet-3", name: "셋", content: "C", shortcut: null, order: 3 });
    expect(createReference.create).toHaveBeenCalledWith(created);
  });

  it("preserves omitted snippet fields and returns false for a missing delete", async () => {
    const now = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const current = {
      id: "snippet-1",
      name: "기존 이름",
      content: "기존 본문",
      shortcut: "old",
      order: 5,
      createdAt: now,
      updatedAt: now,
    };
    const reference = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => current }),
      set: vi.fn(),
      delete: vi.fn(),
    };
    const missingReference = {
      get: vi.fn().mockResolvedValue({ exists: false }),
      delete: vi.fn(),
    };
    const firestore = {
      doc: vi.fn((path: string) => (path.endsWith("missing") ? missingReference : reference)),
    } as unknown as Firestore;

    const updated = await updateFirestoreCustomSnippet(firestore, "snippet-1", { name: "새 이름", shortcut: "" });
    const deleted = await deleteFirestoreCustomSnippet(firestore, "missing");

    expect(updated).toMatchObject({ name: "새 이름", content: "기존 본문", shortcut: null, order: 5 });
    expect(reference.set).toHaveBeenCalledWith(updated);
    expect(deleted).toBe(false);
    expect(missingReference.delete).not.toHaveBeenCalled();
  });
});
