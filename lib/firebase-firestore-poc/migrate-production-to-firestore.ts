import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { applicationDefault, deleteApp, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { digestFirestoreRecords, migratePrismaSnapshotToFirestore, type MigrationCounts } from "./firestore-store";

const PROJECT_ID = "byungskerlog-sql-connect-poc";
const PRODUCTION_ENDPOINT = "ep-old-poetry-a16nvu2i";
const CONFIRMATION = "copy-production-neon-to-firestore";
const APP_NAME = "byungskerlog-live-migration";

const ROOT_COLLECTIONS = [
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
  "postViewVisitors",
  "uniqueVisitors",
] as const;

function assertLiveMigrationEnvironment(): string {
  if (process.env.FIRESTORE_PROJECT_ID !== PROJECT_ID) {
    throw new Error("FIRESTORE_PROJECT_ID must match the approved staging project.");
  }
  if (process.env.FIRESTORE_LIVE_MIGRATION_CONFIRM !== CONFIRMATION) {
    throw new Error("Explicit live migration confirmation is required.");
  }
  if (process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Live migration cannot run with the Firestore Emulator configured.");
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL must be provided through the process environment.");

  const sourceHost = new URL(connectionString).hostname;
  if (!sourceHost.startsWith(`${PRODUCTION_ENDPOINT}.`) || sourceHost.includes("pooler")) {
    throw new Error("The source must be the approved direct Production Neon endpoint.");
  }

  return connectionString;
}

async function assertTargetIsEmpty(db: Firestore): Promise<void> {
  const rootCollections = await db.listCollections();
  assert.equal(rootCollections.length, 0, "The target Firestore must not contain root collections.");

  const nestedReferences = await db.collectionGroup("references").limit(1).get();
  assert.equal(nestedReferences.empty, true, "The target Firestore must not contain nested reference documents.");
}

function keyDocumentId(namespace: string, value: string): string {
  const digest = createHash("sha256").update(`${namespace}\0${value}`).digest("hex").slice(0, 40);
  return `${namespace}-${digest}`;
}

async function assertUniqueKeysMatchSource(db: Firestore, prisma: PrismaClient, expectedCount: number): Promise<void> {
  const [posts, series, books, pages, tags] = await Promise.all([
    prisma.post.findMany({ select: { id: true, slug: true, subSlug: true, linkedShortPostId: true } }),
    prisma.series.findMany({ select: { id: true, slug: true } }),
    prisma.book.findMany({ select: { id: true, slug: true } }),
    prisma.page.findMany({ select: { id: true, slug: true } }),
    prisma.tag.findMany({ select: { id: true, name: true, slug: true } }),
  ]);

  const expectedKeys = [
    ...posts.flatMap((row) => [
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
    ...series.map((row) => ({ namespace: "series.slug", value: row.slug, collection: "series", entityId: row.id })),
    ...books.map((row) => ({ namespace: "books.slug", value: row.slug, collection: "books", entityId: row.id })),
    ...pages.map((row) => ({ namespace: "pages.slug", value: row.slug, collection: "pages", entityId: row.id })),
    ...tags.flatMap((row) => [
      { namespace: "tags.name", value: row.name, collection: "tags", entityId: row.id },
      { namespace: "tags.slug", value: row.slug, collection: "tags", entityId: row.id },
    ]),
  ];

  assert.equal(expectedKeys.length, expectedCount, "Source unique key count is stable.");
  for (const key of expectedKeys) {
    const snapshot = await db.doc(`uniqueKeys/${keyDocumentId(key.namespace, key.value)}`).get();
    assert.deepEqual(snapshot.data(), key, `Unique key mapping exists for ${key.namespace}.`);
  }

  const actualKeys = await db.collection("uniqueKeys").get();
  assert.equal(actualKeys.size, expectedCount, "Target unique key count matches the source.");
}

async function verifyRoundTrip(
  db: Firestore,
  prisma: PrismaClient,
  sourceDigests: Record<string, string>,
  derivedDigests: Record<string, string>,
  expectedCounts: MigrationCounts
): Promise<void> {
  const collections = await Promise.all(ROOT_COLLECTIONS.map((name) => db.collection(name).get()));
  for (const [index, name] of ROOT_COLLECTIONS.entries()) {
    assert.equal(collections[index].size, expectedCounts[name], `${name} document count matches the source.`);
  }

  const referenceSnapshots = await Promise.all(
    collections[ROOT_COLLECTIONS.indexOf("aiKnowledgePresets")].docs.map((preset) =>
      db.collection(`aiKnowledgePresets/${preset.id}/references`).get()
    )
  );
  const references = referenceSnapshots.flatMap((snapshot) => snapshot.docs.map((document) => document.data()));
  assert.equal(references.length, expectedCounts.aiKnowledgeReferences, "Nested reference count matches the source.");

  const sourceCollections = [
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
  for (const [index, name] of sourceCollections.entries()) {
    assert.equal(
      digestFirestoreRecords(collections[index].docs.map((document) => document.data())),
      sourceDigests[name],
      `${name} field digest matches the source.`
    );
  }
  assert.equal(
    digestFirestoreRecords(references),
    sourceDigests.aiKnowledgeReferences,
    "Nested reference digest matches."
  );
  assert.equal(
    digestFirestoreRecords(
      collections[ROOT_COLLECTIONS.indexOf("postViewVisitors")].docs.map((document) => document.data())
    ),
    derivedDigests.postViewVisitors,
    "Per-post visitor rollup digest matches."
  );
  assert.equal(
    digestFirestoreRecords(
      collections[ROOT_COLLECTIONS.indexOf("uniqueVisitors")].docs.map((document) => document.data())
    ),
    derivedDigests.uniqueVisitors,
    "Unique visitor rollup digest matches."
  );

  const [sourcePostTags, sourceDraftTags] = await Promise.all([
    prisma.post.findMany({ select: { tags: { select: { id: true } } } }),
    prisma.draft.findMany({ select: { tags: { select: { id: true } } } }),
  ]);
  const actualPostTags = collections[ROOT_COLLECTIONS.indexOf("posts")].docs.reduce(
    (count, document) => count + (Array.isArray(document.data().tagIds) ? document.data().tagIds.length : 0),
    0
  );
  const actualDraftTags = collections[ROOT_COLLECTIONS.indexOf("drafts")].docs.reduce(
    (count, document) => count + (Array.isArray(document.data().tagIds) ? document.data().tagIds.length : 0),
    0
  );
  assert.equal(
    actualPostTags,
    sourcePostTags.reduce((count, row) => count + row.tags.length, 0),
    "Post tag links match."
  );
  assert.equal(
    actualDraftTags,
    sourceDraftTags.reduce((count, row) => count + row.tags.length, 0),
    "Draft tag links match."
  );
  await assertUniqueKeysMatchSource(db, prisma, expectedCounts.uniqueKeys);
}

async function main(): Promise<void> {
  let stage = "environment validation";
  const sourceConnectionString = assertLiveMigrationEnvironment();
  const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID }, APP_NAME);
  const db = getFirestore(app);
  const prisma = new PrismaClient({ log: [] });

  try {
    stage = "target emptiness check";
    await assertTargetIsEmpty(db);
    stage = "snapshot copy";
    const result = await migratePrismaSnapshotToFirestore(prisma, db);
    stage = "round-trip verification";
    await verifyRoundTrip(db, prisma, result.sourceDigests, result.derivedDigests, result.counts);

    console.log("Production Neon to live Firestore migration verified.");
    console.log(JSON.stringify(result.counts, null, 2));
  } catch (error) {
    const name = error instanceof Error ? error.name : "UnknownError";
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : "unknown";
    let message = error instanceof Error ? error.message : "Unknown failure";
    message = message.replaceAll(sourceConnectionString, "[redacted connection string]");
    message = message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "[redacted connection string]");
    console.error(`Migration failed during ${stage} (${name}, code ${code}): ${message}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
    const currentApp = getApps().find((candidate) => candidate.name === APP_NAME);
    if (currentApp) await deleteApp(currentApp);
  }
}

void main();
