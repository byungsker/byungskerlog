import { createHash } from "node:crypto";
import { Timestamp, type DocumentData, type Firestore } from "firebase-admin/firestore";
import { resolveFirestoreTagIds } from "@/lib/firebase/firestore-admin-content";

export type FirestorePostType = "LONG" | "SHORT";

export interface FirestorePostRecord {
  id: string;
  slug: string;
  subSlug: string | null;
  title: string;
  content: string;
  excerpt: string | null;
  published: boolean;
  createdAt: Date;
  updatedAt: Date;
  seriesId: string | null;
  thumbnail: string | null;
  type: FirestorePostType;
  linkedinUrl: string | null;
  threadsUrl: string | null;
  linkedinContent: string | null;
  threadsContent: string[];
  linkedShortPostId: string | null;
  bookId: string | null;
  tagIds: string[];
  tags: Array<{ id: string; name: string; slug: string }>;
  series: { id: string; name: string; slug: string } | null;
}

export type FirestorePostInput = Pick<
  FirestorePostRecord,
  "title" | "slug" | "content" | "type" | "published"
> &
  Partial<Pick<FirestorePostRecord, "subSlug" | "excerpt" | "thumbnail" | "seriesId" | "bookId" | "linkedinUrl" | "threadsUrl" | "linkedinContent" | "threadsContent" | "linkedShortPostId" | "createdAt">> & {
    tags?: string[];
  };

function toDate(value: unknown, field: string): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  throw new Error(`Firestore Post has an invalid ${field} field.`);
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function uniqueKeyPath(namespace: string, value: string): string {
  const digest = createHash("sha256").update(`${namespace}\0${value}`).digest("hex").slice(0, 40);
  return `uniqueKeys/${namespace}-${digest}`;
}

function postClaims(post: Pick<FirestorePostRecord, "slug" | "subSlug" | "linkedShortPostId">) {
  const claims = [
    ...(post.slug ? [{ namespace: "posts.slug", value: post.slug }] : []),
    ...(post.subSlug ? [{ namespace: "posts.subSlug", value: post.subSlug }] : []),
    ...(post.slug ? [{ namespace: "posts.url", value: post.slug }] : []),
    ...(post.subSlug ? [{ namespace: "posts.url", value: post.subSlug }] : []),
    ...(post.linkedShortPostId ? [{ namespace: "posts.linkedShortPostId", value: post.linkedShortPostId }] : []),
  ];
  return claims.filter(
    (claim, index) => claims.findIndex((candidate) => candidate.namespace === claim.namespace && candidate.value === claim.value) === index
  );
}

async function mapPost(db: Firestore, id: string, data: DocumentData): Promise<FirestorePostRecord> {
  if (typeof data.slug !== "string" || typeof data.title !== "string" || typeof data.content !== "string") {
    throw new Error("Firestore Post has invalid slug, title, or content fields.");
  }
  if (data.type !== "LONG" && data.type !== "SHORT") throw new Error("Firestore Post has an invalid type field.");

  const tagIds = Array.isArray(data.tagIds)
    ? data.tagIds.filter((value): value is string => typeof value === "string")
    : [];
  const [tagSnapshots, seriesSnapshot] = await Promise.all([
    Promise.all(tagIds.map((tagId) => db.doc(`tags/${tagId}`).get())),
    typeof data.seriesId === "string" ? db.doc(`series/${data.seriesId}`).get() : Promise.resolve(null),
  ]);
  const tags = tagSnapshots.flatMap((snapshot) => {
    const tag = snapshot.data();
    if (!snapshot.exists || typeof tag?.name !== "string" || typeof tag.slug !== "string") return [];
    return [{ id: snapshot.id, name: tag.name, slug: tag.slug }];
  });
  const seriesData = seriesSnapshot?.data();
  const series = seriesSnapshot?.exists && typeof seriesData?.name === "string" && typeof seriesData.slug === "string"
    ? { id: seriesSnapshot.id, name: seriesData.name, slug: seriesData.slug }
    : null;

  return {
    id,
    slug: data.slug,
    subSlug: toNullableString(data.subSlug),
    title: data.title,
    content: data.content,
    excerpt: toNullableString(data.excerpt),
    published: data.published === true,
    createdAt: toDate(data.createdAt, "createdAt"),
    updatedAt: toDate(data.updatedAt, "updatedAt"),
    seriesId: toNullableString(data.seriesId),
    thumbnail: toNullableString(data.thumbnail),
    type: data.type,
    linkedinUrl: toNullableString(data.linkedinUrl),
    threadsUrl: toNullableString(data.threadsUrl),
    linkedinContent: toNullableString(data.linkedinContent),
    threadsContent: Array.isArray(data.threadsContent)
      ? data.threadsContent.filter((value): value is string => typeof value === "string")
      : [],
    linkedShortPostId: toNullableString(data.linkedShortPostId),
    bookId: toNullableString(data.bookId),
    tagIds,
    tags,
    series,
  };
}

function toFirestoreData(post: FirestorePostRecord): DocumentData {
  return Object.fromEntries(Object.entries(post).filter(([key]) => key !== "tags" && key !== "series"));
}

async function ensureUrlAvailable(db: Firestore, slug: string, subSlug: string | null, excludeId?: string) {
  const candidates = [...new Set([slug, subSlug].filter((value): value is string => Boolean(value)))];
  const conflicts = await Promise.all(
    candidates.flatMap((candidate) => [
      db.collection("posts").where("slug", "==", candidate).get(),
      db.collection("posts").where("subSlug", "==", candidate).get(),
    ])
  );
  if (conflicts.some((snapshot) => snapshot.docs.some((document) => document.id !== excludeId))) {
    throw new Error("Firestore post URL is already in use.");
  }
}

export async function getFirestoreAdminPosts(db: Firestore): Promise<FirestorePostRecord[]> {
  const snapshot = await db.collection("posts").get();
  return Promise.all(snapshot.docs.map((document) => mapPost(db, document.id, document.data())));
}

export async function getFirestoreAdminPost(db: Firestore, id: string): Promise<FirestorePostRecord | null> {
  const snapshot = await db.doc(`posts/${id}`).get();
  return snapshot.exists ? mapPost(db, id, snapshot.data()!) : null;
}

export async function createFirestorePost(db: Firestore, input: FirestorePostInput): Promise<FirestorePostRecord> {
  const id = db.collection("posts").doc().id;
  const now = new Date();
  const post: FirestorePostRecord = {
    id,
    slug: input.slug,
    subSlug: input.subSlug ?? null,
    title: input.title,
    content: input.content,
    excerpt: input.excerpt ?? null,
    published: input.published,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
    seriesId: input.seriesId ?? null,
    thumbnail: input.thumbnail ?? null,
    type: input.type,
    linkedinUrl: input.linkedinUrl ?? null,
    threadsUrl: input.threadsUrl ?? null,
    linkedinContent: input.linkedinContent ?? null,
    threadsContent: input.threadsContent ?? [],
    linkedShortPostId: input.linkedShortPostId ?? null,
    bookId: input.bookId ?? null,
    tagIds: await resolveFirestoreTagIds(db, input.tags ?? []),
    tags: [],
    series: null,
  };
  await ensureUrlAvailable(db, post.slug, post.subSlug);
  const reference = db.doc(`posts/${id}`);
  const claims = postClaims(post);
  await db.runTransaction(async (transaction) => {
    const keyReferences = claims.map((claim) => db.doc(uniqueKeyPath(claim.namespace, claim.value)));
    const keySnapshots = await Promise.all(keyReferences.map((key) => transaction.get(key)));
    if (keySnapshots.some((snapshot) => snapshot.exists)) throw new Error("Firestore post URL or relation is already in use.");
    transaction.create(reference, toFirestoreData(post));
    claims.forEach((claim, index) =>
      transaction.create(keyReferences[index], {
        ...claim,
        collection: "posts",
        entityId: id,
      })
    );
  });
  return mapPost(db, id, toFirestoreData(post));
}

export async function updateFirestorePost(
  db: Firestore,
  id: string,
  updates: Partial<FirestorePostInput>
): Promise<FirestorePostRecord | null> {
  const reference = db.doc(`posts/${id}`);
  const snapshot = await reference.get();
  if (!snapshot.exists) return null;
  const current = await mapPost(db, id, snapshot.data()!);
  const { tags: updatedTagNames, ...scalarUpdates } = updates;
  const next: FirestorePostRecord = {
    ...current,
    ...scalarUpdates,
    ...(updatedTagNames !== undefined && { tagIds: await resolveFirestoreTagIds(db, updatedTagNames) }),
    subSlug: updates.subSlug === undefined ? current.subSlug : updates.subSlug || null,
    excerpt: updates.excerpt === undefined ? current.excerpt : updates.excerpt || null,
    thumbnail: updates.thumbnail === undefined ? current.thumbnail : updates.thumbnail || null,
    seriesId: updates.seriesId === undefined ? current.seriesId : updates.seriesId || null,
    bookId: updates.bookId === undefined ? current.bookId : updates.bookId || null,
    linkedinUrl: updates.linkedinUrl === undefined ? current.linkedinUrl : updates.linkedinUrl || null,
    threadsUrl: updates.threadsUrl === undefined ? current.threadsUrl : updates.threadsUrl || null,
    linkedinContent: updates.linkedinContent === undefined ? current.linkedinContent : updates.linkedinContent || null,
    threadsContent: updates.threadsContent ?? current.threadsContent,
    updatedAt: new Date(),
  };
  await ensureUrlAvailable(db, next.slug, next.subSlug, id);

  await db.runTransaction(async (transaction) => {
    const documentSnapshot = await transaction.get(reference);
    if (!documentSnapshot.exists) return;
    const currentData = documentSnapshot.data()!;
    const oldRecord = {
      slug: String(currentData.slug),
      subSlug: toNullableString(currentData.subSlug),
      linkedShortPostId: toNullableString(currentData.linkedShortPostId),
    };
    const oldClaims = postClaims(oldRecord as Pick<FirestorePostRecord, "slug" | "subSlug" | "linkedShortPostId">);
    const nextClaims = postClaims(next);
    const paths = new Set([...oldClaims, ...nextClaims].map((claim) => uniqueKeyPath(claim.namespace, claim.value)));
    const keyReferences = [...paths].map((path) => db.doc(path));
    const keySnapshots = await Promise.all(keyReferences.map((key) => transaction.get(key)));
    const keyByPath = new Map(keyReferences.map((key, index) => [key.path, keySnapshots[index]]));

    for (const claim of nextClaims) {
      const keySnapshot = keyByPath.get(uniqueKeyPath(claim.namespace, claim.value));
      if (keySnapshot?.exists && keySnapshot.get("entityId") !== id) {
        throw new Error("Firestore post URL or relation is already in use.");
      }
    }
    for (const claim of oldClaims) {
      if (!nextClaims.some((nextClaim) => nextClaim.namespace === claim.namespace && nextClaim.value === claim.value)) {
        const key = keyByPath.get(uniqueKeyPath(claim.namespace, claim.value));
        if (key?.get("entityId") === id) transaction.delete(key.ref);
      }
    }
    transaction.set(reference, toFirestoreData(next));
    for (const claim of nextClaims) {
      const key = db.doc(uniqueKeyPath(claim.namespace, claim.value));
      if (!keyByPath.get(key.path)?.exists) transaction.create(key, { ...claim, collection: "posts", entityId: id });
    }
  });
  return mapPost(db, id, toFirestoreData(next));
}

export async function deleteFirestorePost(db: Firestore, id: string): Promise<FirestorePostRecord | null> {
  const reference = db.doc(`posts/${id}`);
  let deletedData: DocumentData | null = null;
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists) return;
    const data = snapshot.data()!;
    deletedData = data;
    const claims = postClaims({
      slug: String(data.slug),
      subSlug: toNullableString(data.subSlug),
      linkedShortPostId: toNullableString(data.linkedShortPostId),
    });
    const keyReferences = claims.map((claim) => db.doc(uniqueKeyPath(claim.namespace, claim.value)));
    const keySnapshots = await Promise.all(keyReferences.map((key) => transaction.get(key)));
    keySnapshots.forEach((keySnapshot, index) => {
      if (keySnapshot.exists && keySnapshot.get("entityId") === id) transaction.delete(keyReferences[index]);
    });
    transaction.delete(reference);
  });
  if (!deletedData) return null;
  const linkedLongPosts = await db.collection("posts").where("linkedShortPostId", "==", id).get();
  for (const document of linkedLongPosts.docs) {
    await updateFirestorePost(db, document.id, { linkedShortPostId: null });
  }
  return mapPost(db, id, deletedData);
}

export async function updateFirestorePostPublishState(
  db: Firestore,
  postIds: string[],
  published: boolean
): Promise<string[]> {
  const uniqueIds = [...new Set(postIds)];
  const snapshots = await Promise.all(uniqueIds.map((id) => db.doc(`posts/${id}`).get()));
  const existing = snapshots.filter((snapshot) => snapshot.exists);
  for (let index = 0; index < existing.length; index += 500) {
    const batch = db.batch();
    for (const snapshot of existing.slice(index, index + 500)) batch.update(snapshot.ref, { published, updatedAt: new Date() });
    await batch.commit();
  }
  return existing.map((snapshot) => snapshot.id);
}

export async function deleteFirestorePosts(db: Firestore, postIds: string[]): Promise<string[]> {
  const deletedIds: string[] = [];
  for (const id of [...new Set(postIds)]) {
    if (await deleteFirestorePost(db, id)) deletedIds.push(id);
  }
  return deletedIds;
}

export async function isFirestorePostUrlAvailable(
  db: Firestore,
  slug: string,
  subSlug: string | null,
  excludeId?: string
): Promise<boolean> {
  try {
    await ensureUrlAvailable(db, slug, subSlug, excludeId);
    return true;
  } catch {
    return false;
  }
}
