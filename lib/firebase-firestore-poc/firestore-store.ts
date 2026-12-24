import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import type { DocumentData, Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { Timestamp } from "firebase-admin/firestore";

const WRITE_BATCH_SIZE = 400;

type UniqueKey = {
  namespace: string;
  value: string;
  collection: string;
  entityId: string;
};

type DocumentEntry = {
  path: string;
  data: DocumentData;
};

export interface MigrationCounts {
  posts: number;
  series: number;
  books: number;
  postViews: number;
  readingSessions: number;
  pages: number;
  drafts: number;
  customSnippets: number;
  tags: number;
  aiKnowledgePresets: number;
  aiKnowledgeReferences: number;
  uniqueKeys: number;
  postTagLinks: number;
  draftTagLinks: number;
}

export interface MigrationResult {
  counts: MigrationCounts;
  sourceDigests: Record<string, string>;
}

function uniqueKeyId(namespace: string, value: string): string {
  const digest = createHash("sha256").update(`${namespace}\0${value}`).digest("hex").slice(0, 40);
  return `${namespace}-${digest}`;
}

function uniqueKeyEntry(key: UniqueKey): DocumentEntry {
  return {
    path: `uniqueKeys/${uniqueKeyId(key.namespace, key.value)}`,
    data: {
      namespace: key.namespace,
      value: key.value,
      collection: key.collection,
      entityId: key.entityId,
    },
  };
}

function collectUniqueKeys(input: {
  posts: Array<{ id: string; slug: string; subSlug: string | null; linkedShortPostId: string | null }>;
  series: Array<{ id: string; slug: string }>;
  books: Array<{ id: string; slug: string }>;
  pages: Array<{ id: string; slug: string }>;
  tags: Array<{ id: string; name: string; slug: string }>;
}): UniqueKey[] {
  return [
    ...input.posts.flatMap((row) => [
      { namespace: "posts.slug", value: row.slug, collection: "posts", entityId: row.id },
      ...(row.subSlug
        ? [{ namespace: "posts.subSlug", value: row.subSlug, collection: "posts", entityId: row.id }]
        : []),
      ...(row.linkedShortPostId
        ? [
            {
              namespace: "posts.linkedShortPostId",
              value: row.linkedShortPostId,
              collection: "posts",
              entityId: row.id,
            },
          ]
        : []),
    ]),
    ...input.series.map((row) => ({
      namespace: "series.slug",
      value: row.slug,
      collection: "series",
      entityId: row.id,
    })),
    ...input.books.map((row) => ({ namespace: "books.slug", value: row.slug, collection: "books", entityId: row.id })),
    ...input.pages.map((row) => ({ namespace: "pages.slug", value: row.slug, collection: "pages", entityId: row.id })),
    ...input.tags.flatMap((row) => [
      { namespace: "tags.name", value: row.name, collection: "tags", entityId: row.id },
      { namespace: "tags.slug", value: row.slug, collection: "tags", entityId: row.id },
    ]),
  ];
}

function assertUniqueKeys(keys: UniqueKey[]): void {
  const owners = new Map<string, string>();
  for (const key of keys) {
    const id = uniqueKeyId(key.namespace, key.value);
    const existingOwner = owners.get(id);
    if (existingOwner && existingOwner !== key.entityId) {
      throw new Error(`Duplicate unique value detected in ${key.namespace}`);
    }
    owners.set(id, key.entityId);
  }
}

async function writeEntries(db: Firestore, entries: DocumentEntry[]): Promise<void> {
  for (let offset = 0; offset < entries.length; offset += WRITE_BATCH_SIZE) {
    const batch = db.batch();
    for (const entry of entries.slice(offset, offset + WRITE_BATCH_SIZE)) {
      batch.set(db.doc(entry.path), entry.data);
    }
    await batch.commit();
  }
}

function digestRecords(rows: unknown[]): string {
  const normalized = rows
    .map(normalizeFirestoreValue)
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

export async function migratePrismaSnapshotToFirestore(prisma: PrismaClient, db: Firestore): Promise<MigrationResult> {
  const [
    postsWithTags,
    series,
    books,
    postViews,
    readingSessions,
    pages,
    draftsWithTags,
    customSnippets,
    tags,
    presets,
    references,
  ] = await Promise.all([
    prisma.post.findMany({ include: { tags: true } }),
    prisma.series.findMany(),
    prisma.book.findMany(),
    prisma.postView.findMany(),
    prisma.readingSession.findMany(),
    prisma.page.findMany(),
    prisma.draft.findMany({ include: { tags: true } }),
    prisma.customSnippet.findMany(),
    prisma.tag.findMany(),
    prisma.aIKnowledgePreset.findMany(),
    prisma.aIKnowledgeReference.findMany(),
  ]);

  const posts = postsWithTags.map(({ tags: postTags, ...post }) => ({
    ...post,
    tagIds: postTags.map((tag) => tag.id).sort(),
  }));
  const drafts = draftsWithTags.map(({ tags: draftTags, ...draft }) => ({
    ...draft,
    tagIds: draftTags.map((tag) => tag.id).sort(),
  }));
  const uniqueKeys = collectUniqueKeys({ posts: postsWithTags, series, books, pages, tags });
  assertUniqueKeys(uniqueKeys);

  const entries: DocumentEntry[] = [
    ...posts.map((row) => ({ path: `posts/${row.id}`, data: row })),
    ...series.map((row) => ({ path: `series/${row.id}`, data: row })),
    ...books.map((row) => ({ path: `books/${row.id}`, data: row })),
    ...postViews.map((row) => ({ path: `postViews/${row.id}`, data: row })),
    ...readingSessions.map((row) => ({
      path: `readingSessions/${readingSessionDocumentId(row.postId, row.sessionId)}`,
      data: row,
    })),
    ...pages.map((row) => ({ path: `pages/${row.id}`, data: row })),
    ...drafts.map((row) => ({ path: `drafts/${row.id}`, data: row })),
    ...customSnippets.map((row) => ({ path: `customSnippets/${row.id}`, data: row })),
    ...tags.map((row) => ({ path: `tags/${row.id}`, data: row })),
    ...presets.map((row) => ({ path: `aiKnowledgePresets/${row.id}`, data: row })),
    ...references.map((row) => ({ path: `aiKnowledgePresets/${row.presetId}/references/${row.id}`, data: row })),
    ...uniqueKeys.map(uniqueKeyEntry),
  ];

  await writeEntries(db, entries);

  return {
    counts: {
      posts: posts.length,
      series: series.length,
      books: books.length,
      postViews: postViews.length,
      readingSessions: readingSessions.length,
      pages: pages.length,
      drafts: drafts.length,
      customSnippets: customSnippets.length,
      tags: tags.length,
      aiKnowledgePresets: presets.length,
      aiKnowledgeReferences: references.length,
      uniqueKeys: uniqueKeys.length,
      postTagLinks: posts.reduce((count, post) => count + post.tagIds.length, 0),
      draftTagLinks: drafts.reduce((count, draft) => count + draft.tagIds.length, 0),
    },
    sourceDigests: {
      posts: digestRecords(posts),
      series: digestRecords(series),
      books: digestRecords(books),
      postViews: digestRecords(postViews),
      readingSessions: digestRecords(readingSessions),
      pages: digestRecords(pages),
      drafts: digestRecords(drafts),
      customSnippets: digestRecords(customSnippets),
      tags: digestRecords(tags),
      aiKnowledgePresets: digestRecords(presets),
      aiKnowledgeReferences: digestRecords(references),
    },
  };
}

export function readingSessionDocumentId(postId: string, sessionId: string): string {
  return createHash("sha256").update(`${postId}\0${sessionId}`).digest("hex").slice(0, 40);
}

export function readUniqueEntityId(db: Firestore, namespace: string, value: string): Promise<DocumentData | undefined> {
  return db
    .doc(`uniqueKeys/${uniqueKeyId(namespace, value)}`)
    .get()
    .then((snapshot) => snapshot.data());
}

export interface NewPostInput {
  id: string;
  slug: string;
  title: string;
  content: string;
  tagIds?: string[];
  seriesId?: string | null;
  bookId?: string | null;
  type?: "LONG" | "SHORT";
  published?: boolean;
}

export async function createPostWithDefaults(db: Firestore, input: NewPostInput): Promise<DocumentData> {
  const postRef = db.doc(`posts/${input.id}`);
  const slugKeyRef = db.doc(`uniqueKeys/${uniqueKeyId("posts.slug", input.slug)}`);
  const relationRefs = [
    ...(input.tagIds ?? []).map((tagId) => db.doc(`tags/${tagId}`)),
    ...(input.seriesId ? [db.doc(`series/${input.seriesId}`)] : []),
    ...(input.bookId ? [db.doc(`books/${input.bookId}`)] : []),
  ];
  const now = Timestamp.now();
  const post: DocumentData = {
    id: input.id,
    slug: input.slug,
    title: input.title,
    content: input.content,
    excerpt: null,
    published: input.published ?? false,
    createdAt: now,
    updatedAt: now,
    seriesId: input.seriesId ?? null,
    thumbnail: null,
    subSlug: null,
    type: input.type ?? "LONG",
    linkedinUrl: null,
    threadsUrl: null,
    linkedinContent: null,
    threadsContent: [],
    linkedShortPostId: null,
    bookId: input.bookId ?? null,
    tagIds: input.tagIds ?? [],
  };

  await db.runTransaction(async (transaction) => {
    const slugSnapshot = await transaction.get(slugKeyRef);
    if (slugSnapshot.exists) {
      throw new Error(`Post slug already exists: ${input.slug}`);
    }
    for (const relationRef of relationRefs) {
      const relationSnapshot = await transaction.get(relationRef);
      if (!relationSnapshot.exists) {
        throw new Error(`Related document does not exist: ${relationRef.path}`);
      }
    }
    transaction.create(postRef, post);
    transaction.create(slugKeyRef, {
      namespace: "posts.slug",
      value: input.slug,
      collection: "posts",
      entityId: input.id,
    });
  });

  return post;
}

export async function getPostBySlug(db: Firestore, slug: string): Promise<DocumentData | undefined> {
  const key = await readUniqueEntityId(db, "posts.slug", slug);
  if (!key?.entityId) return undefined;
  const snapshot = await db.doc(`posts/${key.entityId}`).get();
  return snapshot.exists ? snapshot.data() : undefined;
}

export async function listPublishedPostsByTag(db: Firestore, tagId: string): Promise<DocumentData[]> {
  const snapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .where("tagIds", "array-contains", tagId)
    .orderBy("createdAt", "desc")
    .get();
  return snapshot.docs.map((document) => document.data());
}

export async function recordPostView(
  db: Firestore,
  input: {
    id: string;
    postId: string;
    visitorId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    viewedAt?: Date;
  }
): Promise<void> {
  await db.doc(`postViews/${input.id}`).create({
    id: input.id,
    postId: input.postId,
    viewedAt: input.viewedAt ?? Timestamp.now(),
    visitorId: input.visitorId ?? null,
    ipAddress: input.ipAddress ?? null,
    userAgent: input.userAgent ?? null,
  });
}

export async function countDistinctPostViewers(
  db: Firestore,
  postId: string,
  dateRange?: { gte: Date; lt: Date }
): Promise<number> {
  let query = db.collection("postViews").where("postId", "==", postId);
  if (dateRange) {
    query = query.where("viewedAt", ">=", dateRange.gte).where("viewedAt", "<", dateRange.lt);
  }
  const snapshot = await query.select("visitorId", "ipAddress").get();
  const identities = new Set<string>();
  for (const document of snapshot.docs) {
    const data = document.data();
    const visitorId = typeof data.visitorId === "string" ? data.visitorId : "";
    const ipAddress = typeof data.ipAddress === "string" ? data.ipAddress.trim() : "";
    const identity = visitorId !== "" ? visitorId : ipAddress && ipAddress !== "unknown" ? ipAddress : "";
    if (identity) identities.add(identity);
  }
  return identities.size;
}

export interface ReadingSessionInput {
  id: string;
  postId: string;
  sessionId: string;
  maxScrollDepth?: number;
  readingTime?: number;
  completed?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export async function upsertReadingSession(db: Firestore, input: ReadingSessionInput): Promise<void> {
  const ref = db.doc(`readingSessions/${readingSessionDocumentId(input.postId, input.sessionId)}`);
  const now = Timestamp.now();
  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(ref);
    transaction.set(
      ref,
      {
        ...input,
        id: existing.exists ? existing.get("id") : input.id,
        maxScrollDepth: input.maxScrollDepth ?? (existing.exists ? existing.get("maxScrollDepth") : 0),
        readingTime: input.readingTime ?? (existing.exists ? existing.get("readingTime") : 0),
        completed: input.completed ?? (existing.exists ? existing.get("completed") : false),
        createdAt: existing.exists ? existing.get("createdAt") : (input.createdAt ?? now),
        updatedAt: input.updatedAt ?? now,
      },
      { merge: false }
    );
  });
}

export interface ReadingStats {
  sessions: number;
  completed: number;
  averageDepth: number;
}

export async function getReadingStatsByPost(
  db: Firestore,
  postIds: string[],
  dateRange?: { gte: Date; lt: Date }
): Promise<Map<string, ReadingStats>> {
  const stats = new Map<string, ReadingStats>();
  for (let offset = 0; offset < postIds.length; offset += 30) {
    let query = db.collection("readingSessions").where("postId", "in", postIds.slice(offset, offset + 30));
    if (dateRange) {
      query = query.where("createdAt", ">=", dateRange.gte).where("createdAt", "<", dateRange.lt);
    }
    const snapshot = await query.get();
    for (const document of snapshot.docs) {
      const session = document.data();
      const current = stats.get(session.postId) ?? { sessions: 0, completed: 0, averageDepth: 0 };
      current.sessions += 1;
      current.completed += session.completed ? 1 : 0;
      current.averageDepth += Number(session.maxScrollDepth ?? 0);
      stats.set(session.postId, current);
    }
  }
  for (const value of stats.values()) {
    value.averageDepth = value.sessions ? value.averageDepth / value.sessions : 0;
  }
  return stats;
}

async function deleteQueryDocuments(db: Firestore, documents: QueryDocumentSnapshot[]): Promise<number> {
  for (let offset = 0; offset < documents.length; offset += WRITE_BATCH_SIZE) {
    const batch = db.batch();
    for (const document of documents.slice(offset, offset + WRITE_BATCH_SIZE)) {
      batch.delete(document.ref);
    }
    await batch.commit();
  }
  return documents.length;
}

export async function deletePostWithPrismaCascade(db: Firestore, postId: string): Promise<void> {
  const postRef = db.doc(`posts/${postId}`);
  const postSnapshot = await postRef.get();
  if (!postSnapshot.exists) return;
  const post = postSnapshot.data();
  const [views, sessions] = await Promise.all([
    db.collection("postViews").where("postId", "==", postId).get(),
    db.collection("readingSessions").where("postId", "==", postId).get(),
  ]);
  await deleteQueryDocuments(db, views.docs);
  await deleteQueryDocuments(db, sessions.docs);
  const batch = db.batch();
  batch.delete(postRef);
  if (typeof post?.slug === "string") {
    batch.delete(db.doc(`uniqueKeys/${uniqueKeyId("posts.slug", post.slug)}`));
  }
  if (typeof post?.subSlug === "string") {
    batch.delete(db.doc(`uniqueKeys/${uniqueKeyId("posts.subSlug", post.subSlug)}`));
  }
  if (typeof post?.linkedShortPostId === "string") {
    batch.delete(db.doc(`uniqueKeys/${uniqueKeyId("posts.linkedShortPostId", post.linkedShortPostId)}`));
  }
  await batch.commit();
}

export function normalizeFirestoreValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(normalizeFirestoreValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, normalizeFirestoreValue(nested)])
    );
  }
  return value;
}

export function digestFirestoreRecords(rows: unknown[]): string {
  return digestRecords(rows);
}
