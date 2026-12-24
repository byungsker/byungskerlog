import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { deleteApp, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import {
  countDistinctPostViewers,
  createPostWithDefaults,
  deletePostWithPrismaCascade,
  digestFirestoreRecords,
  getReadingStatsByPost,
  getPostBySlug,
  listPublishedPostsByTag,
  migratePrismaSnapshotToFirestore,
  readingSessionDocumentId,
  recordPostView,
  upsertReadingSession,
} from "./firestore-store";
import { getFirestoreDistinctVisitorCounts } from "../firebase/firestore-analytics";

const PROJECT_ID = "demo-byungskerlog-firestore";
const SOURCE_DEVELOPMENT_ENDPOINT = "ep-wandering-tree-a11ymokd";
const SOURCE_PRODUCTION_ENDPOINT = "ep-old-poetry-a16nvu2i";

function loadLocalEnvironment(): void {
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const envPath = resolve(projectRoot, ".env.local");
  const source = readFileSync(envPath, "utf8");

  for (const line of source.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator < 1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
    else if (value.startsWith("'") && value.endsWith("'")) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
}

function assertSafeSourceAndTarget(): "development" | "production" {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must be provided for the read-only source snapshot.");
  const sourceHost = new URL(connectionString).hostname;
  const source = process.env.FIRESTORE_POC_SOURCE ?? "development";
  if (source === "development" && !sourceHost.includes(SOURCE_DEVELOPMENT_ENDPOINT)) {
    throw new Error("The source must be the approved Neon development endpoint.");
  }
  if (source === "production" && !sourceHost.includes(SOURCE_PRODUCTION_ENDPOINT)) {
    throw new Error("The source must be the approved Neon production endpoint.");
  }
  if (source !== "development" && source !== "production") {
    throw new Error("FIRESTORE_POC_SOURCE must be development or production.");
  }

  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (!emulatorHost || !/^(127\.0\.0\.1|localhost):\d+$/.test(emulatorHost)) {
    throw new Error("Firestore Emulator is required. Live Firestore access is blocked by this script.");
  }
  return source;
}

async function readRootCollection(db: ReturnType<typeof getFirestore>, name: string): Promise<unknown[]> {
  const snapshot = await db.collection(name).get();
  return snapshot.docs.map((document) => document.data());
}

async function readNestedReferences(db: ReturnType<typeof getFirestore>): Promise<unknown[]> {
  const presets = await db.collection("aiKnowledgePresets").get();
  const snapshots = await Promise.all(
    presets.docs.map((preset) => db.collection(`aiKnowledgePresets/${preset.id}/references`).get())
  );
  return snapshots.flatMap((snapshot) => snapshot.docs.map((document) => document.data()));
}

async function verifyLegacyPreviewTables(prisma: PrismaClient): Promise<Record<string, number | null>> {
  const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND table_name IN ('Comment', 'CommentReaction')
  `;
  const existingTables = new Set(rows.map((row) => row.table_name));
  const counts: Record<string, number | null> = {};

  for (const tableName of ["Comment", "CommentReaction"] as const) {
    if (!existingTables.has(tableName)) {
      counts[tableName] = null;
      continue;
    }

    const result =
      tableName === "Comment"
        ? await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "Comment"`
        : await prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*)::bigint AS count FROM "CommentReaction"`;
    counts[tableName] = Number(result[0]?.count ?? 0);
    assert.equal(counts[tableName], 0, `${tableName} is outside the current production schema and must be empty`);
  }

  return counts;
}

async function verifyRoundTrip(
  db: ReturnType<typeof getFirestore>,
  sourceDigests: Record<string, string>,
  derivedDigests: Record<string, string>
): Promise<Record<string, number>> {
  const collectionNames = [
    "posts",
    "series",
    "books",
    "postViews",
    "readingSessions",
    "pages",
    "drafts",
    "customSnippets",
    "tags",
    "aiKnowledgePresets",
  ] as const;
  const collections = await Promise.all(collectionNames.map((name) => readRootCollection(db, name)));
  const counts: Record<string, number> = Object.fromEntries(
    collectionNames.map((name, index) => [name, collections[index].length])
  );
  const references = await readNestedReferences(db);
  counts.aiKnowledgeReferences = references.length;
  const [postViewVisitors, uniqueVisitors] = await Promise.all([
    readRootCollection(db, "postViewVisitors"),
    readRootCollection(db, "uniqueVisitors"),
  ]);
  counts.postViewVisitors = postViewVisitors.length;
  counts.uniqueVisitors = uniqueVisitors.length;

  for (const [index, name] of collectionNames.entries()) {
    assert.equal(digestFirestoreRecords(collections[index]), sourceDigests[name], `${name} source/target data match`);
  }
  assert.equal(
    digestFirestoreRecords(references),
    sourceDigests.aiKnowledgeReferences,
    "aiKnowledgeReferences source/target data match"
  );
  assert.equal(
    digestFirestoreRecords(postViewVisitors),
    derivedDigests.postViewVisitors,
    "postViewVisitors digest match"
  );
  assert.equal(digestFirestoreRecords(uniqueVisitors), derivedDigests.uniqueVisitors, "uniqueVisitors digest match");

  const [postDocs, draftDocs, seriesDocs, bookDocs, tagDocs] = await Promise.all([
    db.collection("posts").get(),
    db.collection("drafts").get(),
    db.collection("series").get(),
    db.collection("books").get(),
    db.collection("tags").get(),
  ]);
  const postIds = new Set(postDocs.docs.map((document) => document.id));
  const seriesIds = new Set(seriesDocs.docs.map((document) => document.id));
  const bookIds = new Set(bookDocs.docs.map((document) => document.id));
  const tagIds = new Set(tagDocs.docs.map((document) => document.id));
  for (const post of postDocs.docs.map((document) => document.data())) {
    assert.ok(
      (post.tagIds as string[]).every((tagId) => tagIds.has(tagId)),
      "post tag references exist"
    );
    assert.ok(!post.seriesId || seriesIds.has(post.seriesId), "post series reference exists");
    assert.ok(!post.bookId || bookIds.has(post.bookId), "post book reference exists");
    assert.ok(!post.linkedShortPostId || postIds.has(post.linkedShortPostId), "linked post reference exists");
  }
  for (const draft of draftDocs.docs.map((document) => document.data())) {
    assert.ok(
      (draft.tagIds as string[]).every((tagId) => tagIds.has(tagId)),
      "draft tag references exist"
    );
  }

  return counts;
}

async function verifyFirestoreOperations(db: ReturnType<typeof getFirestore>): Promise<Record<string, string>> {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const tagId = `firestore-poc-tag-${suffix}`;
  const postId = `firestore-poc-post-${suffix}`;
  const slug = `firestore-poc-${suffix}`;
  const now = new Date();

  await db.doc(`tags/${tagId}`).set({
    id: tagId,
    name: `Firestore PoC ${suffix}`,
    slug: `firestore-poc-tag-${suffix}`,
    createdAt: now,
    updatedAt: now,
  });
  await db
    .doc(`series/firestore-poc-series-${suffix}`)
    .set({ id: `firestore-poc-series-${suffix}`, slug: `series-${suffix}` });
  await db
    .doc(`books/firestore-poc-book-${suffix}`)
    .set({ id: `firestore-poc-book-${suffix}`, slug: `book-${suffix}` });
  const presetId = `firestore-poc-preset-${suffix}`;
  const referenceId = `firestore-poc-reference-${suffix}`;
  await db.doc(`aiKnowledgePresets/${presetId}`).set({ id: presetId, name: "PoC preset", instruction: "synthetic" });
  await db.doc(`aiKnowledgePresets/${presetId}/references/${referenceId}`).set({
    id: referenceId,
    presetId,
    title: "PoC reference",
    content: "synthetic reference content",
  });

  const post = await createPostWithDefaults(db, {
    id: postId,
    slug,
    title: "Firestore Emulator 관계 및 기본값 검증",
    content: "synthetic content",
    tagIds: [tagId],
    seriesId: `firestore-poc-series-${suffix}`,
    bookId: `firestore-poc-book-${suffix}`,
  });
  assert.equal(post.type, "LONG", "PostType 기본값은 LONG");
  assert.equal(post.published, false, "published 기본값은 false");
  assert.deepEqual(post.threadsContent, [], "threadsContent 기본값은 빈 배열");
  assert.ok(post.createdAt instanceof Timestamp, "createdAt 기본값 생성");
  assert.ok(post.updatedAt instanceof Timestamp, "updatedAt 기본값 생성");
  assert.equal(post.seriesId, `firestore-poc-series-${suffix}`);
  assert.equal(post.bookId, `firestore-poc-book-${suffix}`);
  await db.doc(`posts/${postId}`).update({ published: true });

  const draftId = `firestore-poc-draft-${suffix}`;
  await db.doc(`drafts/${draftId}`).set({
    id: draftId,
    title: "PoC draft",
    content: "synthetic draft",
    authorId: "poc-author",
    tagIds: [tagId],
    createdAt: now,
    updatedAt: now,
  });
  assert.equal(
    (await db.collection("drafts").where("tagIds", "array-contains", tagId).get()).size,
    1,
    "draft tag relation query"
  );
  const nestedReference = await db.doc(`aiKnowledgePresets/${presetId}/references/${referenceId}`).get();
  assert.equal(nestedReference.get("presetId"), presetId, "AI knowledge reference subcollection relation");

  const duplicate = createPostWithDefaults(db, {
    id: `firestore-poc-duplicate-${suffix}`,
    slug,
    title: "duplicate",
    content: "duplicate",
  });
  await assert.rejects(duplicate, /Post slug already exists/);
  assert.equal((await listPublishedPostsByTag(db, tagId)).length, 1, "tag 기반 published post 조회");

  const viewRange = { gte: new Date(now.getTime() - 60_000), lt: new Date(now.getTime() + 60_000) };
  const previousVisitorCount = await getFirestoreDistinctVisitorCounts(db);
  await recordPostView(db, { id: `view-a-${suffix}`, postId, visitorId: "visitor-a", ipAddress: "203.0.113.10" });
  await recordPostView(db, { id: `view-b-${suffix}`, postId, visitorId: "visitor-a", ipAddress: "203.0.113.11" });
  await recordPostView(db, { id: `view-c-${suffix}`, postId, visitorId: "", ipAddress: " 203.0.113.12 " });
  await recordPostView(db, { id: `view-d-${suffix}`, postId, visitorId: null, ipAddress: "unknown" });
  assert.equal(await countDistinctPostViewers(db, postId, viewRange), 2, "visitorId 우선 및 유효 IP distinct 집계");
  assert.equal(
    await getFirestoreDistinctVisitorCounts(db),
    previousVisitorCount + 2,
    "global distinct visitor aggregate"
  );

  const sessionId = `session-${suffix}`;
  const sourceSessionId = `reading-session-${suffix}`;
  await upsertReadingSession(db, { id: sourceSessionId, postId, sessionId });
  const sessionRef = db.doc(`readingSessions/${readingSessionDocumentId(postId, sessionId)}`);
  const defaultSession = await sessionRef.get();
  assert.equal(defaultSession.get("maxScrollDepth"), 0, "maxScrollDepth 기본값은 0");
  assert.equal(defaultSession.get("readingTime"), 0, "readingTime 기본값은 0");
  assert.equal(defaultSession.get("completed"), false, "completed 기본값은 false");
  const originalCreatedAt = defaultSession.get("createdAt") as Timestamp;
  const firstUpdatedAt = defaultSession.get("updatedAt") as Timestamp;
  await upsertReadingSession(db, {
    id: `ignored-new-id-${suffix}`,
    postId,
    sessionId,
    maxScrollDepth: 86,
    readingTime: 142,
    completed: true,
  });
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 5));
  await upsertReadingSession(db, {
    id: `ignored-second-new-id-${suffix}`,
    postId,
    sessionId,
    maxScrollDepth: 60,
    readingTime: 58,
    completed: false,
  });
  const stats = await getReadingStatsByPost(db, [postId], viewRange);
  assert.deepEqual(stats.get(postId), { sessions: 1, completed: 1, averageDepth: 86 });
  const updatedSession = await sessionRef.get();
  assert.equal(updatedSession.get("id"), sourceSessionId, "upsert preserves the original session ID");
  assert.equal(updatedSession.get("readingTime"), 200, "reading time adds up across updates");
  assert.equal(updatedSession.get("maxScrollDepth"), 86, "maximum scroll depth never decreases");
  assert.equal(updatedSession.get("completed"), true, "completed remains true after later updates");
  assert.equal(updatedSession.get("createdAt").toMillis(), originalCreatedAt.toMillis(), "createdAt is preserved");
  assert.ok(updatedSession.get("updatedAt").toMillis() > firstUpdatedAt.toMillis());

  const found = await getPostBySlug(db, slug);
  assert.equal(found?.id, postId, "unique slug key resolves the post");
  assert.ok(found?.createdAt instanceof Timestamp, "date value survives Timestamp mapping");

  await deletePostWithPrismaCascade(db, postId);
  assert.equal((await db.doc(`posts/${postId}`).get()).exists, false, "post delete removes post document");
  assert.equal(
    (await db.collection("postViews").where("postId", "==", postId).get()).size,
    0,
    "Prisma cascade removes views"
  );
  assert.equal(
    (await db.collection("readingSessions").where("postId", "==", postId).get()).size,
    0,
    "Prisma cascade removes sessions"
  );
  assert.equal(
    (await db.collection("postViewVisitors").where("postId", "==", postId).get()).size,
    0,
    "Post delete removes per-post visitor rollups"
  );
  assert.equal(
    await getFirestoreDistinctVisitorCounts(db),
    previousVisitorCount,
    "Post delete removes global-only visitors"
  );

  return {
    relationships: "passed",
    draftTags: "passed",
    nestedReferences: "passed",
    defaults: "passed",
    uniqueSlug: "passed",
    distinctViews: "passed",
    readingSessionUpsert: "passed",
    dateRoundTrip: "passed",
    cascadeDelete: "passed",
  };
}

async function verifyFirestoreMigration(): Promise<void> {
  loadLocalEnvironment();
  const source = assertSafeSourceAndTarget();
  if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });

  const db = getFirestore();
  const prisma = new PrismaClient();
  try {
    await prisma.$connect();
    const legacyPreviewTables = await verifyLegacyPreviewTables(prisma);
    const migration = await migratePrismaSnapshotToFirestore(prisma, db);
    const roundTripCounts = await verifyRoundTrip(db, migration.sourceDigests, migration.derivedDigests);
    const operationChecks = await verifyFirestoreOperations(db);
    console.log(
      JSON.stringify({
        result: "passed",
        source: `Neon ${source} database (read only)`,
        target: "Firestore Emulator only",
        emptyLegacyPreviewTables: legacyPreviewTables,
        migratedModelCounts: migration.counts,
        roundTripCounts,
        exactModelDigests: Object.keys(migration.sourceDigests).length,
        operationChecks,
      })
    );
  } finally {
    await prisma.$disconnect();
    const app = getApps()[0];
    if (app) await deleteApp(app);
  }
}

verifyFirestoreMigration().catch((error: unknown) => {
  const safeError = error instanceof Error ? error.message : "Unknown Firestore PoC error";
  console.error(safeError);
  process.exitCode = 1;
});
