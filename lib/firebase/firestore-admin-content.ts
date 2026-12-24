import { createHash } from "node:crypto";
import { Timestamp, type DocumentData, type Firestore } from "firebase-admin/firestore";
import type { FirestoreBook, FirestorePage } from "@/lib/firebase/firestore-content";

export interface FirestoreCustomSnippet {
  id: string;
  name: string;
  content: string;
  shortcut: string | null;
  order: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface FirestoreDraft {
  id: string;
  title: string;
  content: string;
  authorId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FirestoreAiKnowledgeReference {
  id: string;
  title: string;
  content: string;
  presetId: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface FirestoreAiKnowledgePreset {
  id: string;
  name: string;
  instruction: string;
  lastUsedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  references: FirestoreAiKnowledgeReference[];
}

export interface FirestoreSeriesRecord {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function toDate(value: unknown, model = "CustomSnippet"): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  throw new Error(`Firestore ${model} has an invalid date field.`);
}

function toNullableDate(value: unknown, model: string): Date | null {
  return value === null || value === undefined ? null : toDate(value, model);
}

function toFirestoreBookRecord(id: string, data: DocumentData): FirestoreBook {
  if (typeof data.title !== "string" || typeof data.author !== "string" || typeof data.slug !== "string") {
    throw new Error("Firestore Book has invalid title, author, or slug fields.");
  }

  return {
    id,
    title: data.title,
    author: data.author,
    slug: data.slug,
    coverImage: typeof data.coverImage === "string" ? data.coverImage : null,
    startedAt: toNullableDate(data.startedAt, "Book"),
    finishedAt: toNullableDate(data.finishedAt, "Book"),
    summary: typeof data.summary === "string" ? data.summary : null,
    createdAt: toDate(data.createdAt, "Book"),
    updatedAt: toDate(data.updatedAt, "Book"),
  };
}

function toFirestorePageRecord(id: string, data: DocumentData): FirestorePage {
  if (typeof data.slug !== "string" || typeof data.title !== "string" || typeof data.content !== "string") {
    throw new Error("Firestore Page has invalid slug, title, or content fields.");
  }

  return {
    id,
    slug: data.slug,
    title: data.title,
    content: data.content,
    createdAt: toDate(data.createdAt, "Page"),
    updatedAt: toDate(data.updatedAt, "Page"),
  };
}

function toFirestoreSeriesRecord(id: string, data: DocumentData): FirestoreSeriesRecord {
  if (typeof data.name !== "string" || typeof data.slug !== "string") {
    throw new Error("Firestore Series has invalid name or slug fields.");
  }

  return {
    id,
    name: data.name,
    slug: data.slug,
    description: typeof data.description === "string" ? data.description : null,
    createdAt: toDate(data.createdAt, "Series"),
    updatedAt: toDate(data.updatedAt, "Series"),
  };
}

function toCustomSnippet(id: string, data: DocumentData): FirestoreCustomSnippet {
  if (typeof data.name !== "string" || typeof data.content !== "string" || typeof data.order !== "number") {
    throw new Error("Firestore CustomSnippet has invalid name, content, or order fields.");
  }

  return {
    id,
    name: data.name,
    content: data.content,
    shortcut: typeof data.shortcut === "string" ? data.shortcut : null,
    order: data.order,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function toDraft(id: string, data: DocumentData): FirestoreDraft {
  if (typeof data.title !== "string" || typeof data.content !== "string" || typeof data.authorId !== "string") {
    throw new Error("Firestore Draft has invalid title, content, or authorId fields.");
  }

  return {
    id,
    title: data.title,
    content: data.content,
    authorId: data.authorId,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function toAiKnowledgeReference(id: string, presetId: string, data: DocumentData): FirestoreAiKnowledgeReference {
  if (typeof data.title !== "string" || typeof data.content !== "string") {
    throw new Error("Firestore AIKnowledgeReference has invalid title or content fields.");
  }

  return {
    id,
    title: data.title,
    content: data.content,
    presetId,
    createdAt: toDate(data.createdAt, "AIKnowledgeReference"),
    updatedAt: toDate(data.updatedAt, "AIKnowledgeReference"),
  };
}

function toAiKnowledgePreset(
  id: string,
  data: DocumentData,
  references: FirestoreAiKnowledgeReference[] = []
): FirestoreAiKnowledgePreset {
  if (typeof data.name !== "string" || typeof data.instruction !== "string") {
    throw new Error("Firestore AIKnowledgePreset has invalid name or instruction fields.");
  }

  return {
    id,
    name: data.name,
    instruction: data.instruction,
    lastUsedAt: toNullableDate(data.lastUsedAt, "AIKnowledgePreset"),
    createdAt: toDate(data.createdAt, "AIKnowledgePreset"),
    updatedAt: toDate(data.updatedAt, "AIKnowledgePreset"),
    references,
  };
}

async function getFirestoreAiKnowledgeReferences(
  db: Firestore,
  presetId: string
): Promise<FirestoreAiKnowledgeReference[]> {
  const snapshot = await db.collection(`aiKnowledgePresets/${presetId}/references`).orderBy("createdAt", "asc").get();
  return snapshot.docs.map((document) => toAiKnowledgeReference(document.id, presetId, document.data()));
}

function tagSlug(tagName: string): string {
  return (
    tagName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || `tag-${Date.now()}`
  );
}

function contentUniqueKeyPath(namespace: string, value: string): string {
  const digest = createHash("sha256").update(`${namespace}\0${value}`).digest("hex").slice(0, 40);
  return `uniqueKeys/${namespace}-${digest}`;
}

function tagUniqueKeyPath(namespace: "tags.name" | "tags.slug", value: string): string {
  return contentUniqueKeyPath(namespace, value);
}

async function createUniqueContentDocument(
  db: Firestore,
  collection: "books" | "series",
  namespace: "books.slug" | "series.slug",
  slug: string,
  data: DocumentData
): Promise<string | null> {
  const reference = db.collection(collection).doc();
  const uniqueKey = db.doc(contentUniqueKeyPath(namespace, slug));
  return db.runTransaction(async (transaction) => {
    const keySnapshot = await transaction.get(uniqueKey);
    if (keySnapshot.exists) return null;
    transaction.create(reference, { id: reference.id, ...data });
    transaction.create(uniqueKey, { namespace, value: slug, collection, entityId: reference.id });
    return reference.id;
  });
}

async function updateUniqueContentDocument(
  db: Firestore,
  collection: "books" | "series",
  namespace: "books.slug" | "series.slug",
  id: string,
  slug: string,
  updates: DocumentData
): Promise<DocumentData | null> {
  const reference = db.doc(`${collection}/${id}`);
  const uniqueKey = db.doc(contentUniqueKeyPath(namespace, slug));
  return db.runTransaction(async (transaction) => {
    const [documentSnapshot, keySnapshot] = await Promise.all([transaction.get(reference), transaction.get(uniqueKey)]);
    if (!documentSnapshot.exists) return null;
    if (keySnapshot.exists && keySnapshot.get("entityId") !== id) return null;

    const next = { ...documentSnapshot.data(), ...updates };
    transaction.set(reference, next);
    if (!keySnapshot.exists) transaction.create(uniqueKey, { namespace, value: slug, collection, entityId: id });
    return next;
  });
}

async function deleteUniqueContentDocument(
  db: Firestore,
  collection: "books" | "series",
  namespace: "books.slug" | "series.slug",
  id: string,
  slug: string
): Promise<boolean> {
  const reference = db.doc(`${collection}/${id}`);
  const uniqueKey = db.doc(contentUniqueKeyPath(namespace, slug));
  return db.runTransaction(async (transaction) => {
    const [documentSnapshot, keySnapshot] = await Promise.all([transaction.get(reference), transaction.get(uniqueKey)]);
    if (!documentSnapshot.exists) return false;
    transaction.delete(reference);
    if (keySnapshot.exists && keySnapshot.get("entityId") === id) transaction.delete(uniqueKey);
    return true;
  });
}

async function clearPostReference(db: Firestore, field: "bookId" | "seriesId", id: string): Promise<void> {
  const snapshot = await db.collection("posts").where(field, "==", id).get();
  for (let index = 0; index < snapshot.docs.length; index += 500) {
    const batch = db.batch();
    for (const document of snapshot.docs.slice(index, index + 500)) {
      batch.update(document.ref, { [field]: null });
    }
    await batch.commit();
  }
}

async function resolveFirestoreDraftTagIds(db: Firestore, names: string[]): Promise<string[]> {
  const requestedNames = names.filter((name, index) => {
    if (typeof name !== "string") return false;
    const normalizedName = name.toLocaleLowerCase();
    return (
      names.findIndex(
        (candidate) => typeof candidate === "string" && candidate.toLocaleLowerCase() === normalizedName
      ) === index
    );
  });
  if (requestedNames.length === 0) return [];

  const collection = db.collection("tags");
  const existingTags = await collection.get();
  const slugs = new Set(
    existingTags.docs.map((document) => document.get("slug")).filter((slug): slug is string => typeof slug === "string")
  );
  const ids: string[] = [];

  for (const name of requestedNames) {
    const normalizedName = name.toLocaleLowerCase();
    const existing = existingTags.docs.find((document) => {
      const candidate = document.get("name");
      return typeof candidate === "string" && candidate.toLocaleLowerCase() === normalizedName;
    });
    if (existing) {
      ids.push(existing.id);
      continue;
    }

    const reference = collection.doc();
    const baseSlug = tagSlug(name);
    const slug = slugs.has(baseSlug) ? `${baseSlug}-${reference.id.slice(0, 8)}` : baseSlug;
    slugs.add(slug);
    const nameKey = db.doc(tagUniqueKeyPath("tags.name", name));
    const slugKey = db.doc(tagUniqueKeyPath("tags.slug", slug));
    const tag = {
      id: reference.id,
      name,
      slug,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const resolvedId = await db.runTransaction(async (transaction) => {
      const [nameKeySnapshot, slugKeySnapshot] = await Promise.all([
        transaction.get(nameKey),
        transaction.get(slugKey),
      ]);
      if (nameKeySnapshot.exists) return String(nameKeySnapshot.get("entityId"));
      if (slugKeySnapshot.exists) throw new Error("Firestore Tag slug is already reserved.");

      transaction.create(reference, tag);
      transaction.create(nameKey, { namespace: "tags.name", value: name, collection: "tags", entityId: reference.id });
      transaction.create(slugKey, { namespace: "tags.slug", value: slug, collection: "tags", entityId: reference.id });
      return reference.id;
    });

    ids.push(resolvedId);
  }

  return ids;
}

export async function getFirestoreCustomSnippets(db: Firestore): Promise<FirestoreCustomSnippet[]> {
  const snapshot = await db.collection("customSnippets").orderBy("order", "asc").get();
  return snapshot.docs.map((document) => toCustomSnippet(document.id, document.data()));
}

export async function createFirestoreCustomSnippet(
  db: Firestore,
  input: { name: string; content: string; shortcut?: string | null; order?: number }
): Promise<FirestoreCustomSnippet> {
  const collection = db.collection("customSnippets");
  const [document, lastOrdered] = await Promise.all([
    Promise.resolve(collection.doc()),
    collection.orderBy("order", "desc").limit(1).get(),
  ]);
  const maximumOrder = lastOrdered.docs[0]?.get("order");
  const now = new Date();
  const snippet: FirestoreCustomSnippet = {
    id: document.id,
    name: input.name,
    content: input.content,
    shortcut: input.shortcut || null,
    order: input.order ?? (typeof maximumOrder === "number" ? maximumOrder : 0) + 1,
    createdAt: now,
    updatedAt: now,
  };

  await document.create(snippet);
  return snippet;
}

export async function updateFirestoreCustomSnippet(
  db: Firestore,
  id: string,
  updates: { name?: string; content?: string; shortcut?: string | null; order?: number }
): Promise<FirestoreCustomSnippet | null> {
  const reference = db.doc(`customSnippets/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return null;
  const current = toCustomSnippet(id, snapshot.data()!);
  const next: FirestoreCustomSnippet = {
    ...current,
    ...updates,
    shortcut: updates.shortcut === undefined ? current.shortcut : updates.shortcut || null,
    updatedAt: new Date(),
  };

  await reference.set(next);
  return next;
}

export async function deleteFirestoreCustomSnippet(db: Firestore, id: string): Promise<boolean> {
  const reference = db.doc(`customSnippets/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return false;
  await reference.delete();
  return true;
}

export async function getFirestoreDrafts(db: Firestore, authorId: string): Promise<FirestoreDraft[]> {
  const snapshot = await db.collection("drafts").where("authorId", "==", authorId).get();
  return snapshot.docs
    .map((document) => toDraft(document.id, document.data()))
    .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime());
}

export async function getFirestoreDraft(db: Firestore, id: string): Promise<FirestoreDraft | null> {
  const snapshot = await db.doc(`drafts/${id}`).get();
  if (!snapshot.exists) return null;
  return toDraft(id, snapshot.data()!);
}

export async function createFirestoreDraft(
  db: Firestore,
  input: { title: string; content: string; authorId: string; tags?: string[] }
): Promise<FirestoreDraft> {
  const reference = db.collection("drafts").doc();
  const now = new Date();
  const draft = {
    id: reference.id,
    title: input.title || "",
    content: input.content || "",
    authorId: input.authorId,
    createdAt: now,
    updatedAt: now,
    tagIds: await resolveFirestoreDraftTagIds(db, input.tags ?? []),
  };
  await reference.create(draft);
  return toDraft(reference.id, draft);
}

export async function updateFirestoreDraft(
  db: Firestore,
  id: string,
  updates: { title?: string; content?: string; tags?: string[] }
): Promise<FirestoreDraft | null> {
  const reference = db.doc(`drafts/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return null;
  const current = snapshot.data()!;
  const tagIds =
    updates.tags === undefined
      ? Array.isArray(current.tagIds)
        ? current.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
        : []
      : await resolveFirestoreDraftTagIds(db, updates.tags);
  const next = {
    ...current,
    ...(updates.title !== undefined && { title: updates.title }),
    ...(updates.content !== undefined && { content: updates.content }),
    tagIds,
    updatedAt: new Date(),
  };
  await reference.set(next);
  return toDraft(id, next);
}

export async function deleteFirestoreDraft(db: Firestore, id: string): Promise<boolean> {
  const reference = db.doc(`drafts/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return false;
  await reference.delete();
  return true;
}

export async function getFirestoreAiKnowledgePresets(db: Firestore): Promise<FirestoreAiKnowledgePreset[]> {
  const snapshot = await db.collection("aiKnowledgePresets").get();
  const presets = await Promise.all(
    snapshot.docs.map(async (document) => {
      const references = await getFirestoreAiKnowledgeReferences(db, document.id);
      return toAiKnowledgePreset(document.id, document.data(), references);
    })
  );

  return presets.sort((left, right) => {
    if (left.lastUsedAt === null && right.lastUsedAt !== null) return -1;
    if (left.lastUsedAt !== null && right.lastUsedAt === null) return 1;
    const lastUsedDifference = (right.lastUsedAt?.getTime() ?? 0) - (left.lastUsedAt?.getTime() ?? 0);
    return lastUsedDifference || right.createdAt.getTime() - left.createdAt.getTime();
  });
}

export async function getFirestoreAiKnowledgePreset(
  db: Firestore,
  id: string
): Promise<FirestoreAiKnowledgePreset | null> {
  const snapshot = await db.doc(`aiKnowledgePresets/${id}`).get();
  if (!snapshot.exists) return null;
  const references = await getFirestoreAiKnowledgeReferences(db, id);
  return toAiKnowledgePreset(id, snapshot.data()!, references);
}

export async function createFirestoreAiKnowledgePreset(
  db: Firestore,
  input: { name: string; instruction: string }
): Promise<FirestoreAiKnowledgePreset> {
  const reference = db.collection("aiKnowledgePresets").doc();
  const now = new Date();
  const preset = toAiKnowledgePreset(
    reference.id,
    {
      name: input.name,
      instruction: input.instruction,
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    },
    []
  );

  await reference.create({
    id: preset.id,
    name: preset.name,
    instruction: preset.instruction,
    lastUsedAt: preset.lastUsedAt,
    createdAt: preset.createdAt,
    updatedAt: preset.updatedAt,
  });
  return preset;
}

export async function updateFirestoreAiKnowledgePreset(
  db: Firestore,
  id: string,
  updates: { name?: string; instruction?: string; lastUsedAt?: Date | null }
): Promise<FirestoreAiKnowledgePreset | null> {
  const reference = db.doc(`aiKnowledgePresets/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return null;

  const current = snapshot.data()!;
  const next = {
    ...current,
    ...(updates.name !== undefined && { name: updates.name }),
    ...(updates.instruction !== undefined && { instruction: updates.instruction }),
    ...(updates.lastUsedAt !== undefined && { lastUsedAt: updates.lastUsedAt }),
    updatedAt: new Date(),
  };
  await reference.set(next);
  const references = await getFirestoreAiKnowledgeReferences(db, id);
  return toAiKnowledgePreset(id, next, references);
}

export async function deleteFirestoreAiKnowledgePreset(db: Firestore, id: string): Promise<boolean> {
  const reference = db.doc(`aiKnowledgePresets/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return false;
  await db.recursiveDelete(reference);
  return true;
}

export async function createFirestoreAiKnowledgeReference(
  db: Firestore,
  presetId: string,
  input: { title: string; content: string }
): Promise<FirestoreAiKnowledgeReference | null> {
  const presetReference = db.doc(`aiKnowledgePresets/${presetId}`);
  if (!(await presetReference.get()).exists) return null;

  const reference = db.collection(`aiKnowledgePresets/${presetId}/references`).doc();
  const now = new Date();
  const result = toAiKnowledgeReference(reference.id, presetId, {
    title: input.title,
    content: input.content,
    createdAt: now,
    updatedAt: now,
  });
  await reference.create({
    id: result.id,
    title: result.title,
    content: result.content,
    presetId: result.presetId,
    createdAt: result.createdAt,
    updatedAt: result.updatedAt,
  });
  return result;
}

export async function getFirestoreAiKnowledgeReferencesForPreset(
  db: Firestore,
  presetId: string
): Promise<FirestoreAiKnowledgeReference[]> {
  return getFirestoreAiKnowledgeReferences(db, presetId);
}

export async function updateFirestoreAiKnowledgeReference(
  db: Firestore,
  presetId: string,
  id: string,
  updates: { title?: string; content?: string }
): Promise<FirestoreAiKnowledgeReference | null> {
  const reference = db.doc(`aiKnowledgePresets/${presetId}/references/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return null;

  const next = {
    ...snapshot.data(),
    ...(updates.title !== undefined && { title: updates.title }),
    ...(updates.content !== undefined && { content: updates.content }),
    updatedAt: new Date(),
  };
  await reference.set(next);
  return toAiKnowledgeReference(id, presetId, next);
}

export async function deleteFirestoreAiKnowledgeReference(
  db: Firestore,
  presetId: string,
  id: string
): Promise<boolean> {
  const reference = db.doc(`aiKnowledgePresets/${presetId}/references/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return false;
  await reference.delete();
  return true;
}

export async function createFirestoreBook(
  db: Firestore,
  input: {
    title: string;
    author: string;
    coverImage: string | null;
    startedAt: Date | null;
    finishedAt: Date | null;
    summary: string | null;
  }
): Promise<FirestoreBook> {
  const baseSlug = input.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const now = new Date();

  for (let suffix = 1; ; suffix += 1) {
    const slug = suffix === 1 ? baseSlug : `${baseSlug}-${suffix}`;
    const id = await createUniqueContentDocument(db, "books", "books.slug", slug, {
      ...input,
      slug,
      createdAt: now,
      updatedAt: now,
    });
    if (id) return toFirestoreBookRecord(id, { id, ...input, slug, createdAt: now, updatedAt: now });
  }
}

export async function updateFirestoreBook(
  db: Firestore,
  id: string,
  updates: {
    title?: string;
    author?: string;
    coverImage?: string | null;
    startedAt?: Date | null;
    finishedAt?: Date | null;
    summary?: string | null;
  }
): Promise<FirestoreBook | null> {
  const snapshot = await db.doc(`books/${id}`).get();
  if (!snapshot.exists) return null;
  const slug = snapshot.get("slug");
  if (typeof slug !== "string") throw new Error("Firestore Book has an invalid slug field.");

  const next = await updateUniqueContentDocument(db, "books", "books.slug", id, slug, {
    ...Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined)),
    updatedAt: new Date(),
  });
  return next ? toFirestoreBookRecord(id, next) : null;
}

export async function deleteFirestoreBook(db: Firestore, id: string): Promise<boolean> {
  const snapshot = await db.doc(`books/${id}`).get();
  if (!snapshot.exists) return false;
  const slug = snapshot.get("slug");
  if (typeof slug !== "string") throw new Error("Firestore Book has an invalid slug field.");
  await clearPostReference(db, "bookId", id);
  return deleteUniqueContentDocument(db, "books", "books.slug", id, slug);
}

export async function createFirestoreSeries(
  db: Firestore,
  input: { name: string; slug: string; description: string | null }
): Promise<FirestoreSeriesRecord | null> {
  const now = new Date();
  const id = await createUniqueContentDocument(db, "series", "series.slug", input.slug, {
    ...input,
    createdAt: now,
    updatedAt: now,
  });
  if (!id) return null;
  return toFirestoreSeriesRecord(id, { id, ...input, createdAt: now, updatedAt: now });
}

export async function updateFirestoreSeries(
  db: Firestore,
  id: string,
  updates: { name?: string; description?: string | null }
): Promise<FirestoreSeriesRecord | null> {
  const snapshot = await db.doc(`series/${id}`).get();
  if (!snapshot.exists) return null;
  const slug = snapshot.get("slug");
  if (typeof slug !== "string") throw new Error("Firestore Series has an invalid slug field.");

  const next = await updateUniqueContentDocument(db, "series", "series.slug", id, slug, {
    ...Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined)),
    updatedAt: new Date(),
  });
  return next ? toFirestoreSeriesRecord(id, next) : null;
}

export async function deleteFirestoreSeries(db: Firestore, id: string): Promise<boolean> {
  const snapshot = await db.doc(`series/${id}`).get();
  if (!snapshot.exists) return false;
  const slug = snapshot.get("slug");
  if (typeof slug !== "string") throw new Error("Firestore Series has an invalid slug field.");
  await clearPostReference(db, "seriesId", id);
  return deleteUniqueContentDocument(db, "series", "series.slug", id, slug);
}

export async function upsertFirestorePageBySlug(
  db: Firestore,
  input: { slug: string; title: string; content: string }
): Promise<FirestorePage> {
  const key = db.doc(contentUniqueKeyPath("pages.slug", input.slug));
  const matchingPages = await db.collection("pages").where("slug", "==", input.slug).limit(1).get();
  const fallbackId = matchingPages.docs[0]?.id;
  const newReference = db.collection("pages").doc();
  const now = new Date();

  const page = await db.runTransaction(async (transaction) => {
    const keySnapshot = await transaction.get(key);
    const entityId = keySnapshot.exists ? keySnapshot.get("entityId") : (fallbackId ?? newReference.id);
    if (typeof entityId !== "string" || entityId.length === 0) {
      throw new Error("Firestore Page unique key has an invalid entityId.");
    }

    const reference = db.doc(`pages/${entityId}`);
    const documentSnapshot = await transaction.get(reference);
    const current = documentSnapshot.data();
    const next = {
      id: entityId,
      slug: input.slug,
      title: input.title,
      content: input.content,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    };
    transaction.set(reference, next);
    if (!keySnapshot.exists) {
      transaction.create(key, {
        namespace: "pages.slug",
        value: input.slug,
        collection: "pages",
        entityId,
      });
    }
    return next;
  });

  return toFirestorePageRecord(page.id, page);
}
