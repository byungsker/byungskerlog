import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  syncFirestorePostsFromPrisma,
  syncFirestoreSeriesRecord,
} from "../firebase/firestore-content-sync";
import {
  getCanonicalLongPost,
  getPost,
  getPrevNextPosts,
  getPublishedPostRedirectTarget,
  getRelatedPosts,
  getSeriesPosts,
  getShortPostsNav,
} from "../post-data";
import { getFirestorePostOpenGraphData } from "../firebase/firestore-content";
import { migratePrismaSnapshotToFirestore, normalizeFirestoreValue } from "./firestore-store";

const PROJECT_ID = "demo-byungskerlog-firestore";
const ALLOWED_SOURCE_HOSTS = ["ep-old-poetry-a16nvu2i", "ep-wandering-tree-a11ymokd"];

function loadLocalEnvironment(): void {
  if (process.env.DATABASE_URL) return;
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const source = readFileSync(resolve(projectRoot, ".env.local"), "utf8");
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

function setContentBackend(value: "prisma" | "firestore"): void {
  process.env.FIRESTORE_CONTENT_BACKEND = value;
}

async function compareBackends<T>(name: string, read: () => Promise<T>): Promise<T> {
  setContentBackend("prisma");
  const expected = await read();
  setContentBackend("firestore");
  const actual = await read();
  assert.deepEqual(normalizeFirestoreValue(actual), normalizeFirestoreValue(expected), `${name} matches Prisma`);
  return actual;
}

async function verifyPublicContentRuntime(): Promise<void> {
  loadLocalEnvironment();
  process.env.FIRESTORE_CONTENT_SYNC_ENABLED = "true";
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required for the read-only snapshot source.");
  const sourceHost = new URL(databaseUrl).hostname;
  if (!ALLOWED_SOURCE_HOSTS.some((host) => sourceHost.includes(host))) {
    throw new Error("The source must be an approved Neon endpoint.");
  }
  if (
    !process.env.FIRESTORE_EMULATOR_HOST ||
    !/^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST)
  ) {
    throw new Error("Firestore Emulator is required. Live Firestore access is blocked by this script.");
  }
  if (process.env.FIRESTORE_CONTENT_BACKEND !== "firestore") {
    throw new Error("FIRESTORE_CONTENT_BACKEND=firestore is required for public content checks.");
  }

  if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore();
  const prisma = new PrismaClient();

  try {
    await prisma.$connect();
    await migratePrismaSnapshotToFirestore(prisma, db);
    const longPost = await prisma.post.findFirst({
      where: { published: true, type: "LONG" },
      orderBy: { createdAt: "desc" },
      include: {
        series: true,
        tags: { select: { name: true } },
        linkedShortPost: { select: { slug: true, title: true } },
        linkedLongPost: { select: { slug: true, title: true } },
      },
    });
    assert.ok(longPost, "published long-form post exists");

    const expectedPost = { ...longPost, tags: longPost.tags.map((tag) => tag.name) };

    const syncSourcePost = await prisma.post.findFirst({
      where: { published: true, tags: { some: {} } },
      include: { tags: true },
    });
    assert.ok(syncSourcePost, "published post with tags exists for sync verification");
    const syncTag = syncSourcePost.tags[0];
    await db.doc("posts/" + syncSourcePost.id).update({ title: "__stale_firestore_title__" });
    await db.doc("tags/" + syncTag.id).update({ name: "__stale_firestore_tag__" });
    await syncFirestorePostsFromPrisma([syncSourcePost.id]);
    assert.equal((await db.doc("posts/" + syncSourcePost.id).get()).get("title"), syncSourcePost.title);
    assert.equal((await db.doc("tags/" + syncTag.id).get()).get("name"), syncTag.name);

    const syncSeries = {
      id: "content-sync-series-" + randomUUID(),
      name: "Emulator sync verification",
      slug: "content-sync-series-" + randomUUID(),
      description: null,
      createdAt: new Date("2024-01-01T00:00:00.000Z"),
      updatedAt: new Date("2024-01-02T00:00:00.000Z"),
    };
    await db.doc("series/" + syncSeries.id).set({ ...syncSeries, name: "__stale_firestore_series__" });
    await syncFirestoreSeriesRecord(syncSeries.id, syncSeries);
    assert.equal((await db.doc("series/" + syncSeries.id).get()).get("name"), syncSeries.name);

    const fixtureId = "content-sync-delete-" + randomUUID();
    const fixtureClaims = [
      { namespace: "posts.slug", value: fixtureId },
      { namespace: "posts.subSlug", value: fixtureId + "-alias" },
      { namespace: "posts.linkedShortPostId", value: "linked-" + randomUUID() },
    ];
    await db.doc("posts/" + fixtureId).set({
      id: fixtureId,
      slug: fixtureClaims[0].value,
      subSlug: fixtureClaims[1].value,
      linkedShortPostId: fixtureClaims[2].value,
    });
    await Promise.all(
      fixtureClaims.map(async ({ namespace, value }) => {
        const digest = createHash("sha256")
          .update(namespace + "\0" + value)
          .digest("hex")
          .slice(0, 40);
        await db.doc("uniqueKeys/" + namespace + "-" + digest).set({
          namespace,
          value,
          collection: "posts",
          entityId: fixtureId,
        });
      })
    );
    await syncFirestorePostsFromPrisma([fixtureId]);
    assert.equal((await db.doc("posts/" + fixtureId).get()).exists, false);
    await Promise.all(
      fixtureClaims.map(async ({ namespace, value }) => {
        const digest = createHash("sha256")
          .update(namespace + "\0" + value)
          .digest("hex")
          .slice(0, 40);
        assert.equal((await db.doc("uniqueKeys/" + namespace + "-" + digest).get()).exists, false);
      })
    );

    const seriesSlugDigest = createHash("sha256")
      .update("series.slug" + "\0" + syncSeries.slug)
      .digest("hex")
      .slice(0, 40);
    await syncFirestoreSeriesRecord(syncSeries.id, null);
    assert.equal((await db.doc("series/" + syncSeries.id).get()).exists, false);
    assert.equal((await db.doc("uniqueKeys/series.slug-" + seriesSlugDigest).get()).exists, false);

    setContentBackend("firestore");
    const [canonicalPost, postByAlias, redirectTarget] = await Promise.all([
      getCanonicalLongPost(longPost.slug),
      getPost(longPost.subSlug ?? longPost.slug),
      getPublishedPostRedirectTarget(longPost.subSlug ?? longPost.slug),
    ]);
    assert.deepEqual(normalizeFirestoreValue(canonicalPost), normalizeFirestoreValue(expectedPost));
    assert.deepEqual(normalizeFirestoreValue(postByAlias), normalizeFirestoreValue(expectedPost));
    assert.deepEqual(redirectTarget, { slug: longPost.slug, type: "LONG" });

    const openGraphExpected = await prisma.post.findFirst({
      where: { published: true, type: "LONG", OR: [{ slug: longPost.slug }, { subSlug: longPost.slug }] },
      select: { title: true, thumbnail: true },
    });
    const openGraphActual = await getFirestorePostOpenGraphData(db, longPost.slug, "LONG");
    assert.deepEqual(openGraphActual, openGraphExpected);

    await compareBackends("series post navigation", () => getSeriesPosts(longPost.seriesId));
    await compareBackends("long post previous/next navigation", () =>
      getPrevNextPosts(longPost.createdAt, longPost.seriesId, longPost.slug, false)
    );
    await compareBackends("related long posts", () => getRelatedPosts(expectedPost.tags, longPost.slug, false));

    const shortPost = await prisma.post.findFirst({
      where: { published: true, type: "SHORT" },
      orderBy: { createdAt: "desc" },
      include: { tags: { select: { name: true } } },
    });
    if (shortPost) {
      await compareBackends("short post previous/next navigation", () =>
        getPrevNextPosts(shortPost.createdAt, shortPost.seriesId, shortPost.slug, true)
      );
      await compareBackends("related short posts", () =>
        getRelatedPosts(
          shortPost.tags.map((tag) => tag.name),
          shortPost.slug,
          true
        )
      );
      await compareBackends("short post navigation", () =>
        getShortPostsNav(shortPost.createdAt, shortPost.slug, shortPost.type)
      );
    }

    console.log(
      JSON.stringify({
        result: "passed",
        target: "Firestore Emulator only",
        checks: {
          detailDataAndRelations: "passed",
          subSlugLookupAndRedirect: "passed",
          openGraphLookup: "passed",
          seriesNavigation: "passed",
          adjacentPostNavigation: "passed",
          relatedPosts: "passed",
          shortPostNavigation: shortPost ? "passed" : "no published short post in source",
          postSeriesAndTagSync: "passed",
          postDeleteAndUniqueKeyCleanup: "passed",
        },
      })
    );
  } finally {
    await prisma.$disconnect();
  }
}

verifyPublicContentRuntime().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unknown public content verification error");
  process.exitCode = 1;
});
