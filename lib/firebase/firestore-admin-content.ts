import { createHash } from "node:crypto";
import { Timestamp, type DocumentData, type Firestore } from "firebase-admin/firestore";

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

function toDate(value: unknown, model = "CustomSnippet"): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  throw new Error(`Firestore ${model} has an invalid date field.`);
}

function toNullableDate(value: unknown, model: string): Date | null {
  return value === null || value === undefined ? null : toDate(value, model);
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

function tagUniqueKeyPath(namespace: "tags.name" | "tags.slug", value: string): string {
  const digest = createHash("sha256").update(`${namespace}\0${value}`).digest("hex").slice(0, 40);
  return `uniqueKeys/${namespace}-${digest}`;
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
