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
