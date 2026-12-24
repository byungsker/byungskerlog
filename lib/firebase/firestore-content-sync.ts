import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { DocumentData, DocumentReference, Firestore } from "firebase-admin/firestore";
import { getAdminFirestore, isFirestoreContentSyncEnabled } from "@/lib/firebase/admin";
import { prisma } from "@/lib/prisma";

type PostWithTags = Prisma.PostGetPayload<{ include: { tags: true } }>;
type TagRecord = PostWithTags["tags"][number];
type BookRecord = NonNullable<Awaited<ReturnType<typeof prisma.book.findUnique>>>;
type PageRecord = NonNullable<Awaited<ReturnType<typeof prisma.page.findUnique>>>;
type SeriesRecord = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
};
type UniqueClaim = {
  namespace:
    | "posts.slug"
    | "posts.subSlug"
    | "posts.linkedShortPostId"
    | "series.slug"
    | "books.slug"
    | "pages.slug"
    | "tags.name"
    | "tags.slug";
  value: string;
  collection: "posts" | "series" | "books" | "pages" | "tags";
  entityId: string;
};

function uniqueKeyPath(namespace: UniqueClaim["namespace"], value: string): string {
  const digest = createHash("sha256")
    .update(namespace + "\0" + value)
    .digest("hex")
    .slice(0, 40);
  return "uniqueKeys/" + namespace + "-" + digest;
}

function getUniqueClaims(collection: UniqueClaim["collection"], entityId: string, data: DocumentData): UniqueClaim[] {
  if (collection === "posts") {
    return [
      ...(typeof data.slug === "string" ? [{ namespace: "posts.slug" as const, value: data.slug }] : []),
      ...(typeof data.subSlug === "string" && data.subSlug
        ? [{ namespace: "posts.subSlug" as const, value: data.subSlug }]
        : []),
      ...(typeof data.linkedShortPostId === "string" && data.linkedShortPostId
        ? [{ namespace: "posts.linkedShortPostId" as const, value: data.linkedShortPostId }]
        : []),
    ].map((claim) => ({ ...claim, collection, entityId }));
  }

  if (collection === "series") {
    return typeof data.slug === "string" ? [{ namespace: "series.slug", value: data.slug, collection, entityId }] : [];
  }

  if (collection === "books") {
    return typeof data.slug === "string" ? [{ namespace: "books.slug", value: data.slug, collection, entityId }] : [];
  }

  if (collection === "pages") {
    return typeof data.slug === "string" ? [{ namespace: "pages.slug", value: data.slug, collection, entityId }] : [];
  }

  return [
    ...(typeof data.name === "string" ? [{ namespace: "tags.name" as const, value: data.name }] : []),
    ...(typeof data.slug === "string" ? [{ namespace: "tags.slug" as const, value: data.slug }] : []),
  ].map((claim) => ({ ...claim, collection, entityId }));
}

async function replaceContentDocument(
  db: Firestore,
  collection: UniqueClaim["collection"],
  entityId: string,
  nextData: DocumentData | null
): Promise<void> {
  const documentRef = db.doc(collection + "/" + entityId);

  await db.runTransaction(async (transaction) => {
    const currentSnapshot = await transaction.get(documentRef);
    if (!currentSnapshot.exists && nextData === null) return;

    const currentClaims = currentSnapshot.exists
      ? getUniqueClaims(collection, entityId, currentSnapshot.data() ?? {})
      : [];
    const nextClaims = nextData ? getUniqueClaims(collection, entityId, nextData) : [];
    const nextPaths = new Set(nextClaims.map((claim) => uniqueKeyPath(claim.namespace, claim.value)));
    const allClaims = [...currentClaims, ...nextClaims];
    const keyRefs = new Map<string, DocumentReference<DocumentData>>();

    for (const claim of allClaims) {
      const path = uniqueKeyPath(claim.namespace, claim.value);
      if (!keyRefs.has(path)) keyRefs.set(path, db.doc(path));
    }

    const keySnapshots = new Map(
      await Promise.all([...keyRefs.entries()].map(async ([path, ref]) => [path, await transaction.get(ref)] as const))
    );

    for (const claim of nextClaims) {
      const path = uniqueKeyPath(claim.namespace, claim.value);
      const keySnapshot = keySnapshots.get(path);
      if (keySnapshot?.exists && keySnapshot.get("entityId") !== entityId) {
        throw new Error("Firestore content unique key is already owned by another document.");
      }
    }

    for (const claim of currentClaims) {
      const path = uniqueKeyPath(claim.namespace, claim.value);
      if (!nextPaths.has(path) && keySnapshots.get(path)?.get("entityId") === entityId) {
        transaction.delete(keyRefs.get(path)!);
      }
    }

    if (nextData) {
      transaction.set(documentRef, nextData);
      for (const claim of nextClaims) {
        transaction.set(db.doc(uniqueKeyPath(claim.namespace, claim.value)), claim);
      }
    } else {
      transaction.delete(documentRef);
    }
  });
}

async function syncTag(db: Firestore, tag: TagRecord): Promise<void> {
  await replaceContentDocument(db, "tags", tag.id, {
    id: tag.id,
    name: tag.name,
    slug: tag.slug,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
  });
}

async function syncPost(db: Firestore, post: PostWithTags): Promise<void> {
  await Promise.all(post.tags.map((tag) => syncTag(db, tag)));
  const { tags, ...fields } = post;
  await replaceContentDocument(db, "posts", post.id, {
    ...fields,
    tagIds: tags.map((tag) => tag.id).sort(),
  });
}

export async function syncFirestorePostsFromPrisma(postIds: string[]): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const ids = [...new Set(postIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  if (ids.length === 0) return;

  const db = getAdminFirestore();
  const records = await prisma.post.findMany({
    where: { id: { in: ids } },
    include: { tags: true },
  });
  const recordsById = new Map(records.map((post) => [post.id, post]));

  for (const id of ids) {
    const post = recordsById.get(id);
    if (post) {
      await syncPost(db, post);
    } else {
      await replaceContentDocument(db, "posts", id, null);
    }
  }
}

export async function syncFirestorePostFromPrisma(postId: string): Promise<void> {
  await syncFirestorePostsFromPrisma([postId]);
}

export async function syncFirestoreSeriesFromPrisma(seriesId: string): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const series = await prisma.series.findUnique({ where: { id: seriesId } });
  await syncFirestoreSeriesRecord(seriesId, series);
}

export async function syncFirestoreSeriesRecord(seriesId: string, series: SeriesRecord | null): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const db = getAdminFirestore();
  await replaceContentDocument(db, "series", seriesId, series ? { ...series } : null);
}

export async function syncFirestoreBookFromPrisma(bookId: string): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const book = await prisma.book.findUnique({ where: { id: bookId } });
  await syncFirestoreBookRecord(bookId, book);
}

export async function syncFirestoreBookRecord(bookId: string, book: BookRecord | null): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const db = getAdminFirestore();
  await replaceContentDocument(db, "books", bookId, book ? { ...book } : null);
}

export async function syncFirestorePageFromPrisma(pageId: string): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const page = await prisma.page.findUnique({ where: { id: pageId } });
  await syncFirestorePageRecord(pageId, page);
}

export async function syncFirestorePageRecord(pageId: string, page: PageRecord | null): Promise<void> {
  if (!isFirestoreContentSyncEnabled()) return;
  const db = getAdminFirestore();
  await replaceContentDocument(db, "pages", pageId, page ? { ...page } : null);
}
