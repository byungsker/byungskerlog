import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  createFirestoreSeries,
  deleteFirestoreSeries,
  updateFirestoreSeries,
} from "../firebase/firestore-admin-content";
import { createFirestorePost, deleteFirestorePost, updateFirestorePost } from "../firebase/firestore-admin-posts";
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

async function verifyPublicContentRuntime(): Promise<void> {
  loadLocalEnvironment();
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

    const fixtureSlug = `runtime-write-${randomUUID()}`;
    const createdPost = await createFirestorePost(db, {
      title: "Firestore write verification",
      slug: fixtureSlug,
      content: "Temporary emulator fixture",
      published: false,
      type: "LONG",
    });
    assert.equal((await db.doc(`posts/${createdPost.id}`).get()).exists, true);
    const updatedPost = await updateFirestorePost(db, createdPost.id, { title: "Firestore update verification" });
    assert.equal(updatedPost?.title, "Firestore update verification");
    assert.equal((await deleteFirestorePost(db, createdPost.id))?.id, createdPost.id);
    assert.equal((await db.doc(`posts/${createdPost.id}`).get()).exists, false);

    const fixtureSeriesSlug = `runtime-series-${randomUUID()}`;
    const createdSeries = await createFirestoreSeries(db, {
      name: "Firestore emulator verification",
      slug: fixtureSeriesSlug,
      description: null,
    });
    assert.ok(createdSeries);
    assert.equal((await updateFirestoreSeries(db, createdSeries.id, { name: "Updated emulator verification" }))?.name, "Updated emulator verification");
    assert.equal(await deleteFirestoreSeries(db, createdSeries.id), true);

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

    assert.ok(Array.isArray(await getSeriesPosts(longPost.seriesId)));
    const adjacentPosts = await getPrevNextPosts(longPost.createdAt, longPost.seriesId, longPost.slug, false);
    assert.ok(adjacentPosts && "prevPost" in adjacentPosts && "nextPost" in adjacentPosts);
    assert.ok(Array.isArray(await getRelatedPosts(expectedPost.tags, longPost.slug, false)));

    const shortPost = await prisma.post.findFirst({
      where: { published: true, type: "SHORT" },
      orderBy: { createdAt: "desc" },
      include: { tags: { select: { name: true } } },
    });
    if (shortPost) {
      await getPrevNextPosts(shortPost.createdAt, shortPost.seriesId, shortPost.slug, true);
      await getRelatedPosts(
        shortPost.tags.map((tag) => tag.name),
        shortPost.slug,
        true
      );
      await getShortPostsNav(shortPost.createdAt, shortPost.slug, shortPost.type);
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
          directFirestorePostWrites: "passed",
          directFirestoreSeriesWrites: "passed",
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
