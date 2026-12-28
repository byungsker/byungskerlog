import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  digestFirestoreRecords,
  normalizeFirestoreValue,
  preparePrismaMigrationSnapshot,
  type FirestoreMigrationEntry,
  type MigrationCounts,
} from "./firestore-store";

const PROJECT_ID = "byungskerlog-sql-connect-poc";
const PRODUCTION_ENDPOINT = "ep-old-poetry-a16nvu2i";
const CONFIRMATION = "refresh-production-neon-to-staging-firestore";
const DOCUMENTS_ROOT = `projects/${PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_API = `https://firestore.googleapis.com/v1/${DOCUMENTS_ROOT}`;
const MAX_WRITES_PER_COMMIT = 400;
const MAX_COMMIT_BYTES = 7 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 950 * 1024;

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
  "uniqueKeys",
] as const;

type FirestoreDocument = {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
};

function assertMigrationEnvironment(): string {
  if (process.env.FIRESTORE_PROJECT_ID !== PROJECT_ID) {
    throw new Error("FIRESTORE_PROJECT_ID must match the approved staging project.");
  }
  if (process.env.FIRESTORE_LIVE_MIGRATION_CONFIRM !== CONFIRMATION) {
    throw new Error("Explicit production-to-staging migration confirmation is required.");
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

function getFirebaseCliAccessToken(): string {
  execFileSync("firebase", ["projects:list", "--json"], { stdio: "ignore" });
  const configPath = join(homedir(), ".config", "configstore", "firebase-tools.json");
  const config = JSON.parse(readFileSync(configPath, "utf8")) as { tokens?: { access_token?: string } };
  const accessToken = config.tokens?.access_token;
  if (!accessToken) throw new Error("Firebase CLI credentials are unavailable.");
  return accessToken;
}

async function requestJson<T>(accessToken: string, url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body && { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`Firestore request failed (${response.status}).`);
  const body = await response.text();
  return body ? (JSON.parse(body) as T) : ({} as T);
}

function encodeFirestoreValue(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: "NULL_VALUE" };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeFirestoreValue) } };
  if (value && typeof value === "object") {
    return { mapValue: { fields: encodeFirestoreFields(value as Record<string, unknown>) } };
  }
  throw new Error("The production snapshot contains an unsupported Firestore value.");
}

function encodeFirestoreFields(value: Record<string, unknown>): Record<string, Record<string, unknown>> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => [key, encodeFirestoreValue(child)])
  );
}

function decodeFirestoreValue(value: Record<string, unknown>): unknown {
  if ("nullValue" in value) return null;
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("timestampValue" in value) return new Date(String(value.timestampValue));
  if ("arrayValue" in value) {
    const values = (value.arrayValue as { values?: Array<Record<string, unknown>> }).values ?? [];
    return values.map(decodeFirestoreValue);
  }
  if ("mapValue" in value) {
    const fields = (value.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    return decodeFirestoreFields(fields);
  }
  throw new Error("Firestore returned a value that the migration verifier does not support.");
}

function decodeFirestoreFields(fields: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]));
}

async function listCollectionIds(accessToken: string, parent: string): Promise<string[]> {
  const result = await requestJson<{ collectionIds?: string[] }>(
    accessToken,
    `https://firestore.googleapis.com/v1/${parent}:listCollectionIds`,
    {
      method: "POST",
      body: JSON.stringify({ pageSize: 1000 }),
    }
  );
  return result.collectionIds ?? [];
}

async function listDocuments(accessToken: string, collectionResource: string): Promise<FirestoreDocument[]> {
  const documents: FirestoreDocument[] = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`https://firestore.googleapis.com/v1/${collectionResource}`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const result = await requestJson<{ documents?: FirestoreDocument[]; nextPageToken?: string }>(
      accessToken,
      url.toString()
    );
    documents.push(...(result.documents ?? []));
    pageToken = result.nextPageToken;
  } while (pageToken);
  return documents;
}

async function assertSupportedTarget(accessToken: string): Promise<void> {
  const rootCollections = await listCollectionIds(accessToken, DOCUMENTS_ROOT);
  const allowed = new Set<string>(ROOT_COLLECTIONS);
  const unexpected = rootCollections.filter((collectionId) => !allowed.has(collectionId));
  if (unexpected.length > 0) {
    throw new Error(`Refusing to prune unexpected root collections: ${unexpected.join(", ")}`);
  }

  const presets = await listDocuments(accessToken, `${DOCUMENTS_ROOT}/aiKnowledgePresets`);
  for (const preset of presets) {
    if (!preset.name) throw new Error("Firestore returned a preset without a document name.");
    const children = await listCollectionIds(accessToken, preset.name);
    if (children.some((collectionId) => collectionId !== "references")) {
      throw new Error("Refusing to prune an unexpected nested collection under aiKnowledgePresets.");
    }
  }
}

function documentPath(document: FirestoreDocument): string {
  const marker = "/documents/";
  const offset = document.name?.indexOf(marker) ?? -1;
  if (offset < 0) throw new Error("Firestore returned a document with an invalid resource name.");
  return document.name!.slice(offset + marker.length);
}

function firestoreDocumentData(document: FirestoreDocument): Record<string, unknown> {
  return decodeFirestoreFields(document.fields ?? {});
}

async function commitWrites(accessToken: string, writes: Array<Record<string, unknown>>): Promise<void> {
  if (writes.length === 0) return;
  await requestJson(accessToken, `${FIRESTORE_API}:commit`, {
    method: "POST",
    body: JSON.stringify({ writes }),
  });
}

async function writeSnapshot(accessToken: string, entries: FirestoreMigrationEntry[]): Promise<void> {
  let batch: Array<Record<string, unknown>> = [];
  let batchBytes = 0;

  for (const entry of entries) {
    const write = {
      update: {
        name: `${DOCUMENTS_ROOT}/${entry.path}`,
        fields: encodeFirestoreFields(entry.data),
      },
    };
    const writeBytes = Buffer.byteLength(JSON.stringify(write));
    if (writeBytes > MAX_DOCUMENT_BYTES) {
      throw new Error(`A source document exceeds the supported Firestore document size: ${entry.path}`);
    }
    if (batch.length >= MAX_WRITES_PER_COMMIT || batchBytes + writeBytes > MAX_COMMIT_BYTES) {
      await commitWrites(accessToken, batch);
      batch = [];
      batchBytes = 0;
    }
    batch.push(write);
    batchBytes += writeBytes;
  }

  await commitWrites(accessToken, batch);
}

async function pruneStaleDocuments(accessToken: string, expectedPaths: Set<string>): Promise<number> {
  const staleNames: string[] = [];
  for (const collectionId of await listCollectionIds(accessToken, DOCUMENTS_ROOT)) {
    const documents = await listDocuments(accessToken, `${DOCUMENTS_ROOT}/${collectionId}`);
    for (const document of documents) {
      if (!document.name) throw new Error("Firestore returned a document without a resource name.");
      if (!expectedPaths.has(documentPath(document))) staleNames.push(document.name);

      if (collectionId === "aiKnowledgePresets") {
        const childCollections = await listCollectionIds(accessToken, document.name);
        for (const childCollection of childCollections) {
          const childDocuments = await listDocuments(accessToken, `${document.name}/${childCollection}`);
          for (const childDocument of childDocuments) {
            if (!childDocument.name) throw new Error("Firestore returned a nested document without a resource name.");
            if (!expectedPaths.has(documentPath(childDocument))) staleNames.push(childDocument.name);
          }
        }
      }
    }
  }

  for (let offset = 0; offset < staleNames.length; offset += MAX_WRITES_PER_COMMIT) {
    const writes = staleNames.slice(offset, offset + MAX_WRITES_PER_COMMIT).map((name) => ({ delete: name }));
    await commitWrites(accessToken, writes);
  }
  return staleNames.length;
}

async function verifySnapshot(
  accessToken: string,
  entries: FirestoreMigrationEntry[],
  expectedCounts: MigrationCounts,
  sourceDigests: Record<string, string>,
  derivedDigests: Record<string, string>
): Promise<void> {
  const expectedByRoot = new Map<string, unknown[]>(ROOT_COLLECTIONS.map((name) => [name, []]));
  const expectedReferences: unknown[] = [];
  for (const entry of entries) {
    if (entry.path.split("/").length === 4 && entry.path.startsWith("aiKnowledgePresets/")) {
      expectedReferences.push(entry.data);
    } else {
      expectedByRoot.get(entry.path.split("/", 1)[0])?.push(entry.data);
    }
  }

  const actualByRoot = new Map<string, unknown[]>();
  for (const collectionId of ROOT_COLLECTIONS) {
    const documents = await listDocuments(accessToken, `${DOCUMENTS_ROOT}/${collectionId}`);
    const data = documents.map(firestoreDocumentData);
    actualByRoot.set(collectionId, data);
    assert.equal(data.length, expectedCounts[collectionId], `${collectionId} document count matches the source.`);
    assert.equal(
      digestFirestoreRecords(data),
      digestFirestoreRecords(expectedByRoot.get(collectionId) ?? []),
      `${collectionId} full field digest matches the source snapshot.`
    );
  }

  const presetDocuments = await listDocuments(accessToken, `${DOCUMENTS_ROOT}/aiKnowledgePresets`);
  const actualReferences: unknown[] = [];
  for (const preset of presetDocuments) {
    if (!preset.name) throw new Error("Firestore returned a preset without a document name.");
    const nested = await listDocuments(accessToken, `${preset.name}/references`);
    actualReferences.push(...nested.map(firestoreDocumentData));
  }
  assert.equal(
    actualReferences.length,
    expectedCounts.aiKnowledgeReferences,
    "Nested reference count matches the source."
  );
  assert.equal(
    digestFirestoreRecords(actualReferences),
    digestFirestoreRecords(expectedReferences),
    "Nested reference full field digest matches the source snapshot."
  );

  for (const name of [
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
  ] as const) {
    assert.equal(
      digestFirestoreRecords(actualByRoot.get(name) ?? []),
      sourceDigests[name],
      `${name} source/target digest matches.`
    );
  }
  for (const name of ["postViewVisitors", "uniqueVisitors"] as const) {
    assert.equal(
      digestFirestoreRecords(actualByRoot.get(name) ?? []),
      derivedDigests[name],
      `${name} derived digest matches.`
    );
  }

  const posts = actualByRoot.get("posts") ?? [];
  const drafts = actualByRoot.get("drafts") ?? [];
  const postTagLinks = posts.reduce<number>(
    (count, post) =>
      count +
      (Array.isArray((post as { tagIds?: unknown }).tagIds) ? (post as { tagIds: unknown[] }).tagIds.length : 0),
    0
  );
  const draftTagLinks = drafts.reduce<number>(
    (count, draft) =>
      count +
      (Array.isArray((draft as { tagIds?: unknown }).tagIds) ? (draft as { tagIds: unknown[] }).tagIds.length : 0),
    0
  );
  assert.equal(postTagLinks, expectedCounts.postTagLinks, "Post tag links match the source.");
  assert.equal(draftTagLinks, expectedCounts.draftTagLinks, "Draft tag links match the source.");
  assert.equal(
    digestFirestoreRecords(actualByRoot.get("uniqueKeys") ?? []),
    digestFirestoreRecords(expectedByRoot.get("uniqueKeys") ?? []),
    "Unique key mappings match the source snapshot."
  );
}

async function main(): Promise<void> {
  let stage = "environment validation";
  const sourceConnectionString = assertMigrationEnvironment();
  const accessToken = getFirebaseCliAccessToken();
  const prisma = new PrismaClient({ log: [] });

  try {
    stage = "target collection preflight";
    await assertSupportedTarget(accessToken);
    stage = "production snapshot read";
    const snapshot = await preparePrismaMigrationSnapshot(prisma);
    stage = "Firestore snapshot write";
    await writeSnapshot(accessToken, snapshot.entries);
    stage = "stale staging document cleanup";
    const staleDocumentsDeleted = await pruneStaleDocuments(
      accessToken,
      new Set(snapshot.entries.map((entry) => entry.path))
    );
    stage = "full field digest verification";
    await verifySnapshot(
      accessToken,
      snapshot.entries,
      snapshot.result.counts,
      snapshot.result.sourceDigests,
      snapshot.result.derivedDigests
    );

    console.log("Production Neon to staging Firestore migration verified.");
    console.log(JSON.stringify({ counts: snapshot.result.counts, staleDocumentsDeleted }, null, 2));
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
  }
}

void main();
