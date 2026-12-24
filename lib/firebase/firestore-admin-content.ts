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

function toDate(value: unknown): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  throw new Error("Firestore CustomSnippet has an invalid date field.");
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
