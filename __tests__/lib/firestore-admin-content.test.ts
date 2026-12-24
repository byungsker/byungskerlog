import { describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import {
  createFirestoreAiKnowledgePreset,
  createFirestoreAiKnowledgeReference,
  createFirestoreBook,
  createFirestoreCustomSnippet,
  createFirestoreDraft,
  deleteFirestoreAiKnowledgePreset,
  deleteFirestoreAiKnowledgeReference,
  deleteFirestoreBook,
  deleteFirestoreCustomSnippet,
  deleteFirestoreDraft,
  getFirestoreAiKnowledgePresets,
  getFirestoreDraft,
  getFirestoreCustomSnippets,
  updateFirestoreAiKnowledgePreset,
  updateFirestoreAiKnowledgeReference,
  updateFirestoreCustomSnippet,
  updateFirestoreDraft,
  upsertFirestorePageBySlug,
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

  it("creates drafts with normalized tag links and tag unique keys", async () => {
    const draftReference = { id: "draft-1", create: vi.fn() };
    const tagReference = { id: "tag-1" };
    const tagCollection = { get: vi.fn().mockResolvedValue({ docs: [] }), doc: vi.fn().mockReturnValue(tagReference) };
    const transaction = {
      get: vi.fn().mockResolvedValue({ exists: false }),
      create: vi.fn(),
    };
    const firestore = {
      collection: vi.fn((name: string) => (name === "tags" ? tagCollection : { doc: () => draftReference })),
      doc: vi.fn((path: string) => ({ path })),
      runTransaction: vi.fn(async (callback: (value: typeof transaction) => Promise<string>) => callback(transaction)),
    } as unknown as Firestore;

    const draft = await createFirestoreDraft(firestore, {
      title: "초안",
      content: "본문",
      authorId: "author-1",
      tags: ["React", "react"],
    });

    expect(draft).toMatchObject({ id: "draft-1", title: "초안", content: "본문", authorId: "author-1" });
    expect(draftReference.create).toHaveBeenCalledWith(expect.objectContaining({ tagIds: ["tag-1"] }));
    expect(transaction.create).toHaveBeenCalledTimes(3);
    expect(transaction.create).toHaveBeenCalledWith(
      tagReference,
      expect.objectContaining({ name: "React", slug: "react" })
    );
  });

  it("reads, updates, and deletes drafts while preserving omitted tag links", async () => {
    const now = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const current = {
      id: "draft-1",
      title: "기존 제목",
      content: "본문",
      authorId: "author-1",
      createdAt: now,
      updatedAt: now,
      tagIds: ["tag-1"],
    };
    const reference = {
      get: vi.fn().mockResolvedValue({ exists: true, data: () => current }),
      set: vi.fn(),
      delete: vi.fn(),
    };
    const firestore = { doc: vi.fn().mockReturnValue(reference) } as unknown as Firestore;

    const existing = await getFirestoreDraft(firestore, "draft-1");
    const updated = await updateFirestoreDraft(firestore, "draft-1", { title: "새 제목" });
    const deleted = await deleteFirestoreDraft(firestore, "draft-1");

    expect(existing).toMatchObject({ id: "draft-1", title: "기존 제목", authorId: "author-1" });
    expect(existing).not.toHaveProperty("tagIds");
    expect(updated).toMatchObject({ title: "새 제목", content: "본문", authorId: "author-1" });
    expect(reference.set).toHaveBeenCalledWith(expect.objectContaining({ tagIds: ["tag-1"] }));
    expect(deleted).toBe(true);
    expect(reference.delete).toHaveBeenCalledOnce();
  });

  it("reads presets with ordered nested references and preserves Prisma ordering", async () => {
    const createdAt = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const usedAt = Timestamp.fromDate(new Date("2026-08-03T00:00:00.000Z"));
    const referenceDocument = {
      id: "ref-1",
      data: () => ({
        title: "참고",
        content: "내용",
        createdAt,
        updatedAt: createdAt,
      }),
    };
    const rootCollection = {
      get: vi.fn().mockResolvedValue({
        docs: [
          {
            id: "used",
            data: () => ({
              name: "사용한 preset",
              instruction: "지침",
              lastUsedAt: usedAt,
              createdAt,
              updatedAt: createdAt,
            }),
          },
          {
            id: "unused",
            data: () => ({
              name: "미사용 preset",
              instruction: "지침",
              lastUsedAt: null,
              createdAt,
              updatedAt: createdAt,
            }),
          },
        ],
      }),
    };
    const referenceCollection = {
      orderBy: vi.fn().mockReturnValue({ get: vi.fn().mockResolvedValue({ docs: [referenceDocument] }) }),
    };
    const firestore = {
      collection: vi.fn((path: string) => (path === "aiKnowledgePresets" ? rootCollection : referenceCollection)),
    } as unknown as Firestore;

    const presets = await getFirestoreAiKnowledgePresets(firestore);

    expect(presets.map((preset) => preset.id)).toEqual(["unused", "used"]);
    expect(presets[1].references).toEqual([
      {
        id: "ref-1",
        title: "참고",
        content: "내용",
        presetId: "used",
        createdAt: createdAt.toDate(),
        updatedAt: createdAt.toDate(),
      },
    ]);
    expect(referenceCollection.orderBy).toHaveBeenCalledWith("createdAt", "asc");
  });

  it("creates and updates presets while keeping references out of root documents", async () => {
    const createdAt = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const presetDocument = {
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({
          name: "기존",
          instruction: "기존 지침",
          lastUsedAt: null,
          createdAt,
          updatedAt: createdAt,
        }),
      }),
      set: vi.fn(),
    };
    const createdDocument = { id: "preset-new", create: vi.fn() };
    const firestore = {
      collection: vi.fn((path: string) =>
        path === "aiKnowledgePresets"
          ? { doc: () => createdDocument }
          : { orderBy: () => ({ get: async () => ({ docs: [] }) }) }
      ),
      doc: vi.fn().mockReturnValue(presetDocument),
    } as unknown as Firestore;

    const created = await createFirestoreAiKnowledgePreset(firestore, { name: "새 preset", instruction: "지침" });
    const updated = await updateFirestoreAiKnowledgePreset(firestore, "preset-1", { name: "수정" });

    expect(created).toMatchObject({ id: "preset-new", name: "새 preset", instruction: "지침", references: [] });
    expect(createdDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: "preset-new", name: "새 preset", instruction: "지침", lastUsedAt: null })
    );
    expect(updated).toMatchObject({ id: "preset-1", name: "수정", instruction: "기존 지침", references: [] });
    expect(presetDocument.set).toHaveBeenCalledWith(
      expect.objectContaining({ name: "수정", instruction: "기존 지침" })
    );
  });

  it("creates, updates, and deletes references under their preset and recursively deletes presets", async () => {
    const now = Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z"));
    const presetDocument = { get: vi.fn().mockResolvedValue({ exists: true, data: () => ({}) }) };
    const referenceDocument = {
      id: "ref-new",
      create: vi.fn(),
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ title: "기존", content: "내용", createdAt: now, updatedAt: now }),
      }),
      set: vi.fn(),
      delete: vi.fn(),
    };
    const document = vi.fn((path: string) => (path.includes("/references/") ? referenceDocument : presetDocument));
    const firestore = {
      collection: vi.fn().mockReturnValue({ doc: () => referenceDocument }),
      doc: document,
      recursiveDelete: vi.fn(),
    } as unknown as Firestore;

    const created = await createFirestoreAiKnowledgeReference(firestore, "preset-1", {
      title: "새 참고",
      content: "새 내용",
    });
    const updated = await updateFirestoreAiKnowledgeReference(firestore, "preset-1", "ref-new", { title: "수정" });
    const deletedReference = await deleteFirestoreAiKnowledgeReference(firestore, "preset-1", "ref-new");
    const deletedPreset = await deleteFirestoreAiKnowledgePreset(firestore, "preset-1");

    expect(created).toMatchObject({ id: "ref-new", presetId: "preset-1", title: "새 참고" });
    expect(updated).toMatchObject({ id: "ref-new", presetId: "preset-1", title: "수정", content: "내용" });
    expect(deletedReference).toBe(true);
    expect(deletedPreset).toBe(true);
    expect(referenceDocument.create).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ref-new", presetId: "preset-1", title: "새 참고" })
    );
    expect(referenceDocument.set).toHaveBeenCalledWith(expect.objectContaining({ title: "수정" }));
    expect(referenceDocument.delete).toHaveBeenCalledOnce();
    expect(firestore.recursiveDelete).toHaveBeenCalledWith(presetDocument);
  });

  it("creates books with unique slugs and keeps the existing numeric suffix behavior", async () => {
    const createdReferences = [{ id: "book-collision" }, { id: "book-new" }];
    const collection = { doc: vi.fn().mockImplementation(() => createdReferences.shift()) };
    const transaction = {
      get: vi.fn().mockResolvedValueOnce({ exists: true }).mockResolvedValueOnce({ exists: false }),
      create: vi.fn(),
    };
    const firestore = {
      collection: vi.fn().mockReturnValue(collection),
      doc: vi.fn((path: string) => ({ path })),
      runTransaction: vi.fn(async (callback: (value: typeof transaction) => Promise<string | null>) =>
        callback(transaction)
      ),
    } as unknown as Firestore;

    const book = await createFirestoreBook(firestore, {
      title: "Clean Code",
      author: "Robert Martin",
      coverImage: null,
      startedAt: null,
      finishedAt: null,
      summary: null,
    });

    expect(book).toMatchObject({ id: "book-new", slug: "clean-code-2", title: "Clean Code" });
    expect(transaction.create).toHaveBeenCalledTimes(2);
    expect(transaction.create).toHaveBeenLastCalledWith(
      { path: expect.stringContaining("books.slug-") },
      expect.objectContaining({ namespace: "books.slug", value: "clean-code-2", entityId: "book-new" })
    );
  });

  it("upserts pages and claims their slug without using a relational store", async () => {
    const pageReference = { id: "page-1" };
    const keyReference = { path: "uniqueKeys/pages.slug-hash" };
    const pages = {
      where: vi
        .fn()
        .mockReturnValue({ limit: vi.fn().mockReturnValue({ get: vi.fn().mockResolvedValue({ docs: [] }) }) }),
      doc: vi.fn().mockReturnValue(pageReference),
    };
    const transaction = {
      get: vi
        .fn()
        .mockResolvedValueOnce({ exists: false })
        .mockResolvedValueOnce({ exists: false, data: () => undefined }),
      set: vi.fn(),
      create: vi.fn(),
    };
    const firestore = {
      collection: vi.fn().mockReturnValue(pages),
      doc: vi.fn((path: string) => (path.startsWith("uniqueKeys/") ? keyReference : pageReference)),
      runTransaction: vi.fn(async (callback: (value: typeof transaction) => Promise<unknown>) => callback(transaction)),
    } as unknown as Firestore;

    const page = await upsertFirestorePageBySlug(firestore, {
      slug: "about",
      title: "About",
      content: "소개",
    });

    expect(page).toMatchObject({ id: "page-1", slug: "about", title: "About", content: "소개" });
    expect(transaction.set).toHaveBeenCalledWith(
      pageReference,
      expect.objectContaining({ id: "page-1", slug: "about", title: "About", content: "소개" })
    );
    expect(transaction.create).toHaveBeenCalledWith(
      keyReference,
      expect.objectContaining({ namespace: "pages.slug", value: "about", entityId: "page-1" })
    );
  });

  it("clears post book references before deleting the book and its unique claim", async () => {
    const bookReference = {
      path: "books/book-1",
      get: vi.fn().mockResolvedValue({ exists: true, get: () => "clean-code" }),
    };
    const keyReference = { path: "uniqueKeys/books.slug-hash" };
    const postReference = { path: "posts/post-1" };
    const batch = { update: vi.fn(), commit: vi.fn() };
    const transaction = {
      get: vi.fn(async (reference: { path: string }) =>
        reference.path === bookReference.path ? { exists: true } : { exists: true, get: () => "book-1" }
      ),
      delete: vi.fn(),
    };
    const firestore = {
      doc: vi.fn((path: string) => (path === bookReference.path ? bookReference : keyReference)),
      collection: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ get: vi.fn().mockResolvedValue({ docs: [{ ref: postReference }] }) }),
      }),
      batch: vi.fn().mockReturnValue(batch),
      runTransaction: vi.fn(async (callback: (value: typeof transaction) => Promise<boolean>) => callback(transaction)),
    } as unknown as Firestore;

    const deleted = await deleteFirestoreBook(firestore, "book-1");

    expect(deleted).toBe(true);
    expect(batch.update).toHaveBeenCalledWith(postReference, { bookId: null });
    expect(batch.commit).toHaveBeenCalledOnce();
    expect(transaction.delete).toHaveBeenCalledWith(bookReference);
    expect(transaction.delete).toHaveBeenCalledWith(keyReference);
  });
});
