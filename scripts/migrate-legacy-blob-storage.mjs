import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "byungskerlog-sql-connect-poc";
const BUCKET_NAME = `${PROJECT_ID}.firebasestorage.app`;
const FIRESTORE_ROOT = `projects/${PROJECT_ID}/databases/(default)/documents`;
const FIRESTORE_API = `https://firestore.googleapis.com/v1/${FIRESTORE_ROOT}`;
const STORAGE_UPLOAD_API = `https://storage.googleapis.com/upload/storage/v1/b/${BUCKET_NAME}/o`;
const CONTENT_COLLECTIONS = ["posts", "drafts", "pages", "aiKnowledgePresets", "series", "tags"];
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const DRY_RUN = process.argv.includes("--dry-run");
const ACCESS_TOKEN = execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8" }).trim();

const MIME_EXTENSIONS = new Map([
  ["image/avif", ".avif"],
  ["image/gif", ".gif"],
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      ...(options.body && { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Google API request failed (${response.status}): ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}

async function listDocuments(collectionResource) {
  const documents = [];
  let pageToken;

  do {
    const url = new URL(`https://firestore.googleapis.com/v1/${collectionResource}`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const result = await requestJson(url);
    documents.push(...(result.documents ?? []));
    pageToken = result.nextPageToken;
  } while (pageToken);

  return documents;
}

async function listCollectionIds(parentResource) {
  const result = await requestJson(`https://firestore.googleapis.com/v1/${parentResource}:listCollectionIds`, {
    method: "POST",
    body: JSON.stringify({ pageSize: 1000 }),
  });
  return result.collectionIds ?? [];
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (nextIndex < items.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await mapper(items[index], index);
      }
    })
  );

  return results;
}

async function collectContentDocuments(collectionId) {
  const documents = await listDocuments(`${FIRESTORE_ROOT}/${collectionId}`);
  const allDocuments = [...documents];
  let pendingParents = documents;

  while (pendingParents.length > 0) {
    const nestedIds = await mapWithConcurrency(pendingParents, 8, (document) => listCollectionIds(document.name));
    const childCollections = nestedIds.flatMap((ids, index) =>
      ids.map((id) => `${pendingParents[index].name}/${encodeURIComponent(id)}`)
    );
    const childDocuments = (await mapWithConcurrency(childCollections, 8, listDocuments)).flat();
    allDocuments.push(...childDocuments);
    pendingParents = childDocuments;
  }

  return allDocuments;
}

function collectLegacyUrls(value, urls) {
  if (Array.isArray(value)) {
    for (const item of value) collectLegacyUrls(item, urls);
    return;
  }

  if (!value || typeof value !== "object") return;

  if (typeof value.stringValue === "string") {
    const matches = value.stringValue.match(/https:\/\/[a-z0-9.-]+\.public\.blob\.vercel-storage\.com\/[^\s"'<>)]*/gi) ?? [];
    for (const match of matches) {
      const candidate = match.replace(/[.,;!?]+$/g, "");
      const url = new URL(candidate);
      if (url.protocol === "https:" && url.hostname.endsWith(".public.blob.vercel-storage.com")) urls.add(candidate);
    }
  }

  for (const child of Object.values(value)) collectLegacyUrls(child, urls);
}

function replaceLegacyUrls(value, urlMap) {
  if (Array.isArray(value)) return value.map((item) => replaceLegacyUrls(item, urlMap));
  if (!value || typeof value !== "object") return value;

  if (typeof value.stringValue === "string") {
    let stringValue = value.stringValue;
    for (const [oldUrl, newUrl] of urlMap) stringValue = stringValue.split(oldUrl).join(newUrl);
    return { ...value, stringValue };
  }

  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, replaceLegacyUrls(child, urlMap)]));
}

async function downloadLegacyImage(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Legacy image download failed (${response.status})`);

  const contentType = (response.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
  const extension = MIME_EXTENSIONS.get(contentType);
  if (!extension) throw new Error(`Unsupported legacy image content type: ${contentType || "missing"}`);

  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_FILE_BYTES) {
    throw new Error(`Legacy image exceeds the ${MAX_FILE_BYTES} byte migration limit`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_FILE_BYTES) throw new Error(`Legacy image exceeds the ${MAX_FILE_BYTES} byte migration limit`);
  return { bytes, contentType, extension };
}

async function uploadImage(bytes, contentType, extension, sourceUrl) {
  const digest = createHash("sha256").update(sourceUrl).digest("hex");
  const pathname = `legacy-vercel/${digest}${extension}`;
  const downloadToken = randomUUID();
  const boundary = `firebase-storage-${randomUUID()}`;
  const metadata = {
    name: pathname,
    contentType,
    cacheControl: "public, max-age=31536000, immutable",
    metadata: { firebaseStorageDownloadTokens: downloadToken },
  };
  const multipartBody = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const response = await fetch(`${STORAGE_UPLOAD_API}?uploadType=multipart`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });
  if (!response.ok) throw new Error(`Firebase Storage upload failed (${response.status}): ${(await response.text()).slice(0, 500)}`);

  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET_NAME}/o/${encodeURIComponent(pathname)}?alt=media&token=${downloadToken}`;
}

async function commitDocumentUpdates(documents, urlMap) {
  const writes = documents
    .map((document) => ({
      update: { name: document.name, fields: replaceLegacyUrls(document.fields ?? {}, urlMap) },
      ...(document.updateTime && { currentDocument: { updateTime: document.updateTime } }),
    }))
    .filter((write, index) => JSON.stringify(write.update.fields) !== JSON.stringify(documents[index].fields ?? {}));

  if (writes.length === 0) return 0;

  const result = await requestJson(`${FIRESTORE_API}:commit`, {
    method: "POST",
    body: JSON.stringify({ writes }),
  });
  return result.writeResults?.length ?? writes.length;
}

async function main() {
  const documents = [];
  for (const collectionId of CONTENT_COLLECTIONS) {
    documents.push(...(await collectContentDocuments(collectionId)));
  }

  const legacyUrls = new Set();
  for (const document of documents) collectLegacyUrls(document.fields ?? {}, legacyUrls);

  if (DRY_RUN) {
    console.log(JSON.stringify({ dryRun: true, scannedDocuments: documents.length, uniqueLegacyUrls: legacyUrls.size }));
    return;
  }

  const migratedUrls = new Map();
  for (const url of legacyUrls) {
    const image = await downloadLegacyImage(url);
    migratedUrls.set(url, await uploadImage(image.bytes, image.contentType, image.extension, url));
  }

  const updatedDocuments = await commitDocumentUpdates(documents, migratedUrls);
  console.log(
    JSON.stringify({
      dryRun: false,
      scannedDocuments: documents.length,
      migratedUrls: migratedUrls.size,
      updatedDocuments,
    })
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Storage migration failed");
  process.exitCode = 1;
});
