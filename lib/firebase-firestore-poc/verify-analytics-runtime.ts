import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { GET as getPostStats } from "../../app/api/posts-by-slug/[slug]/stats/route";
import { POST as recordView } from "../../app/api/posts-by-slug/[slug]/views/route";
import { POST as recordReadingSession } from "../../app/api/posts-by-slug/[slug]/reading-session/route";
import { isFirestoreAnalyticsEnabled } from "../firebase/admin";
import { getFirestoreDistinctPostViewers, getFirestoreDistinctVisitorCounts } from "../firebase/firestore-analytics";
import { migratePrismaSnapshotToFirestore, readingSessionDocumentId } from "./firestore-store";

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

async function verifyAnalyticsRuntime(): Promise<void> {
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
  if (process.env.FIRESTORE_ANALYTICS_BACKEND !== "firestore") {
    throw new Error("FIRESTORE_ANALYTICS_BACKEND=firestore is required for runtime route checks.");
  }

  if (getApps().length === 0) initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore();
  const prisma = new PrismaClient();

  try {
    await prisma.$connect();
    await migratePrismaSnapshotToFirestore(prisma, db);

    assert.equal(isFirestoreAnalyticsEnabled(), true);
    const posts = await db.collection("posts").where("published", "==", true).limit(99).get();
    const post = posts.docs.map((document) => document.data()).find((document) => document.type === "LONG");
    assert.ok(post, "published long-form post exists in migrated Firestore data");

    const postViewCountBefore = await getFirestoreDistinctPostViewers(db, post.id);
    const visitorCountBefore = await getFirestoreDistinctVisitorCounts(db);
    const viewRequest = new NextRequest(`http://localhost/api/posts-by-slug/${post.slug}/views`, {
      method: "POST",
      headers: {
        "x-forwarded-for": `192.0.2.${Math.floor(Math.random() * 200) + 1}`,
        "user-agent": "Firestore Emulator runtime verification",
      },
    });
    const viewResponse = await recordView(viewRequest, { params: Promise.resolve({ slug: post.slug }) });
    assert.equal(viewResponse.status, 201, "view API records an event in Firestore");
    assert.equal(await getFirestoreDistinctPostViewers(db, post.id), postViewCountBefore + 1);
    assert.equal(await getFirestoreDistinctVisitorCounts(db), visitorCountBefore + 1);

    const statsRequest = new NextRequest(`http://localhost/api/posts-by-slug/${post.slug}/stats`);
    const statsResponse = await getPostStats(statsRequest, { params: Promise.resolve({ slug: post.slug }) });
    assert.equal(statsResponse.status, 200);
    assert.equal((await statsResponse.json()).total, postViewCountBefore + 1);

    const sessionId = `runtime-${randomUUID()}`;
    const firstSessionRequest = new NextRequest(`http://localhost/api/posts-by-slug/${post.slug}/reading-session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, maxScrollDepth: 82, readingTime: 17, completed: false }),
    });
    const secondSessionRequest = new NextRequest(`http://localhost/api/posts-by-slug/${post.slug}/reading-session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, maxScrollDepth: 31, readingTime: 25, completed: true }),
    });
    assert.equal(
      (await recordReadingSession(firstSessionRequest, { params: Promise.resolve({ slug: post.slug }) })).status,
      200
    );
    assert.equal(
      (await recordReadingSession(secondSessionRequest, { params: Promise.resolve({ slug: post.slug }) })).status,
      200
    );
    const session = await db.doc(`readingSessions/${readingSessionDocumentId(post.id, sessionId)}`).get();
    assert.equal(session.get("maxScrollDepth"), 82);
    assert.equal(session.get("readingTime"), 42);
    assert.equal(session.get("completed"), true);

    console.log(
      JSON.stringify({
        result: "passed",
        target: "Firestore Emulator only",
        routes: {
          postViewWrite: "passed",
          postViewStatsRead: "passed",
          readingSessionUpsert: "passed",
        },
      })
    );
  } finally {
    await prisma.$disconnect();
  }
}

verifyAnalyticsRuntime().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unknown Firestore runtime verification error");
  process.exitCode = 1;
});
