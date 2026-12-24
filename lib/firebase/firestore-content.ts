import {
  Timestamp,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { isPostIndexable } from "@/lib/content-policy";
import { PUBLICLY_SUPPRESSED_POST_SLUGS, isPublicPostSlug } from "@/lib/public-post-policy";

export interface PostDetailWithRelations {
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
  type: "LONG" | "SHORT";
  linkedinUrl: string | null;
  threadsUrl: string | null;
  linkedinContent: string | null;
  threadsContent: string[];
  linkedShortPostId: string | null;
  bookId: string | null;
  series: { id: string; name: string; slug: string; description: string | null; createdAt: Date; updatedAt: Date } | null;
  tags: Array<{ name: string }>;
  linkedShortPost: { slug: string; title: string } | null;
  linkedLongPost: { slug: string; title: string } | null;
}

export interface SeriesWithPostCount {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { posts: number };
}

export type FirestoreBook = {
  id: string;
  title: string;
  author: string;
  slug: string;
  coverImage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  summary: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type FirestoreBookListItem = FirestoreBook & { _count: { posts: number } };

export type FirestoreBookDetail = FirestoreBook & {
  posts: Array<{
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    createdAt: Date;
  }>;
};

export type FirestoreBookApiDetail = FirestoreBook & { posts: DocumentData[] };

export type FirestorePage = {
  id: string;
  slug: string;
  title: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
};

export type FirestoreContributionPost = {
  id: string;
  title: string;
  slug: string;
  type: "LONG" | "SHORT";
  createdAt: Date;
};

export type FirestoreSeriesPublicPost = {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  type: "LONG" | "SHORT";
  thumbnail: string | null;
  createdAt: Date;
};

export type FirestoreSeriesSummary = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
  _count: { posts: number };
};

export type FirestoreSeriesDetail = Omit<FirestoreSeriesSummary, "_count"> & {
  posts: FirestoreSeriesPublicPost[];
};

export interface FirestoreSitemapPost {
  slug: string;
  content: string;
  updatedAt: Date;
  type: "LONG" | "SHORT";
  seriesId: string | null;
  tagIds: string[];
}

export interface FirestoreSitemapSeries {
  id: string;
  slug: string;
  updatedAt: Date;
}

export interface FirestoreSitemapTag {
  id: string;
  name: string;
  updatedAt: Date;
}

export interface FirestoreFeedPost {
  slug: string;
  title: string;
  excerpt: string | null;
  createdAt: Date;
  type: "LONG" | "SHORT";
  tags: string[];
}

export interface FirestorePostArchiveItem {
  id: string;
  slug: string;
  subSlug: string | null;
  title: string;
  excerpt: string | null;
  content: string;
  thumbnail: string | null;
  tags: string[];
  type: "LONG" | "SHORT";
  published: true;
  createdAt: Date;
  updatedAt: Date;
  series: { id: string; name: string; slug: string } | null;
}

export interface FirestorePublishedAnalyticsPost {
  id: string;
  title: string;
  slug: string;
  createdAt: Date;
  tags: Array<{ name: string }>;
}

export interface FirestoreTagListItem {
  id: string;
  slug: string;
  tag: string;
  count: number;
}

export interface FirestoreTagPagePost {
  id: string;
  title: string;
  slug: string;
  subSlug: string | null;
  excerpt: string | null;
  content: string;
  thumbnail: string | null;
  type: "LONG" | "SHORT";
  published: true;
  createdAt: Date;
  updatedAt: Date;
  tags: string[];
  series: { id: string; name: string; slug: string } | null;
}

export interface FirestoreTagPageData {
  id: string;
  name: string;
  slug: string;
  indexablePostCount: number;
  posts: FirestoreTagPagePost[];
}

export interface FirestoreSeriesPost {
  slug: string;
  title: string;
  createdAt: Date;
}

export type FirestoreRelatedPost = FirestoreSeriesPost & {
  excerpt: string | null;
  tags: string[];
};

function toDate(value: unknown, field: string): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  throw new Error(`Firestore Post has an invalid ${field} field.`);
}

function toNullableDate(value: unknown, field: string): Date | null {
  return value === null || value === undefined ? null : toDate(value, field);
}

function normalizeFirestoreValue(value: unknown): unknown {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(normalizeFirestoreValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, nested]) => [key, normalizeFirestoreValue(nested)]));
  }
  return value;
}

function toFirestoreSeries(document: QueryDocumentSnapshot<DocumentData>) {
  const source = normalizeFirestoreValue(document.data()) as DocumentData;
  if (typeof source.name !== "string" || typeof source.slug !== "string") {
    throw new Error("Firestore Series has invalid name or slug fields.");
  }

  return {
    id: document.id,
    name: source.name,
    slug: source.slug,
    description: typeof source.description === "string" ? source.description : null,
    createdAt: toDate(source.createdAt, "createdAt"),
    updatedAt: toDate(source.updatedAt, "updatedAt"),
  };
}

function toFirestoreBookData(id: string, data: DocumentData): FirestoreBook {
  const source = normalizeFirestoreValue(data) as DocumentData;
  if (typeof source.title !== "string" || typeof source.author !== "string" || typeof source.slug !== "string") {
    throw new Error("Firestore Book has invalid title, author, or slug fields.");
  }

  return {
    id,
    title: source.title,
    author: source.author,
    slug: source.slug,
    coverImage: typeof source.coverImage === "string" ? source.coverImage : null,
    startedAt: toNullableDate(source.startedAt, "startedAt"),
    finishedAt: toNullableDate(source.finishedAt, "finishedAt"),
    summary: typeof source.summary === "string" ? source.summary : null,
    createdAt: toDate(source.createdAt, "createdAt"),
    updatedAt: toDate(source.updatedAt, "updatedAt"),
  };
}

function toFirestoreBook(document: QueryDocumentSnapshot<DocumentData>): FirestoreBook {
  return toFirestoreBookData(document.id, document.data());
}

function toFirestorePage(document: QueryDocumentSnapshot<DocumentData>): FirestorePage {
  const source = normalizeFirestoreValue(document.data()) as DocumentData;
  if (typeof source.slug !== "string" || typeof source.title !== "string" || typeof source.content !== "string") {
    throw new Error("Firestore Page has invalid slug, title, or content fields.");
  }

  return {
    id: document.id,
    slug: source.slug,
    title: source.title,
    content: source.content,
    createdAt: toDate(source.createdAt, "createdAt"),
    updatedAt: toDate(source.updatedAt, "updatedAt"),
  };
}

export async function getFirestorePageBySlug(db: Firestore, slug: string): Promise<FirestorePage | null> {
  const snapshot = await db.collection("pages").where("slug", "==", slug).limit(1).get();
  return snapshot.docs[0] ? toFirestorePage(snapshot.docs[0]) : null;
}

export async function getFirestorePublicContributionPosts(db: Firestore): Promise<FirestoreContributionPost[]> {
  const snapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .select("slug", "title", "type", "createdAt")
    .get();
  const posts = snapshot.docs.flatMap((document) => {
    const source = document.data();
    if (!isPublicPostSlug(String(source.slug))) return [];
    if (typeof source.title !== "string" || (source.type !== "LONG" && source.type !== "SHORT")) {
      throw new Error("Firestore Contribution Post has invalid title or type fields.");
    }
    return [
      {
        id: document.id,
        slug: String(source.slug),
        title: source.title,
        type: source.type,
        createdAt: toDate(source.createdAt, "createdAt"),
      },
    ];
  });

  return posts.sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
}

export async function getFirestorePublishedAnalyticsPosts(
  db: Firestore,
  input: { type?: "LONG" | "SHORT"; createdAt?: { gte: Date; lt: Date }; includeTags?: boolean } = {}
): Promise<FirestorePublishedAnalyticsPost[]> {
  let query = db.collection("posts").where("published", "==", true);
  if (input.type) query = query.where("type", "==", input.type);
  if (input.createdAt) {
    query = query.where("createdAt", ">=", input.createdAt.gte).where("createdAt", "<", input.createdAt.lt);
  }

  const snapshot = await query.select("title", "slug", "createdAt", "tagIds").get();
  const tagNames = input.includeTags
    ? new Map(
        (await db.collection("tags").select("name").get()).docs.flatMap((document) => {
          const name = document.get("name");
          return typeof name === "string" ? [[document.id, name] as const] : [];
        })
      )
    : new Map<string, string>();

  return snapshot.docs.map((document) => {
    const source = document.data();
    if (typeof source.title !== "string" || typeof source.slug !== "string") {
      throw new Error("Firestore Analytics Post has invalid title or slug fields.");
    }
    const tagIds = Array.isArray(source.tagIds)
      ? source.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
      : [];

    return {
      id: document.id,
      title: source.title,
      slug: source.slug,
      createdAt: toDate(source.createdAt, "createdAt"),
      tags: input.includeTags
        ? tagIds.map((tagId) => {
            const name = tagNames.get(tagId);
            if (!name) throw new Error("Firestore Post contains a missing Tag reference.");
            return { name };
          })
        : [],
    };
  });
}

async function getFirestoreBookPosts(db: Firestore, bookId: string): Promise<FirestoreBookDetail["posts"]> {
  const snapshot = await db.collection("posts").where("bookId", "==", bookId).orderBy("createdAt", "desc").get();

  return snapshot.docs.map((document) => {
    const source = normalizeFirestoreValue(document.data()) as DocumentData;
    if (typeof source.title !== "string" || typeof source.slug !== "string") {
      throw new Error("Firestore Book Post has invalid title or slug fields.");
    }
    return {
      id: document.id,
      title: source.title,
      slug: source.slug,
      excerpt: typeof source.excerpt === "string" ? source.excerpt : null,
      createdAt: toDate(source.createdAt, "createdAt"),
    };
  });
}

export async function getFirestoreBookList(db: Firestore): Promise<FirestoreBookListItem[]> {
  const snapshot = await db.collection("books").get();
  const books = await Promise.all(
    snapshot.docs.map(async (document) => {
      const book = toFirestoreBook(document);
      const postsCount = await db.collection("posts").where("bookId", "==", document.id).count().get();
      return { ...book, _count: { posts: postsCount.data().count } };
    })
  );

  return books.sort((left, right) => {
    if (left.finishedAt === null) return right.finishedAt === null ? 0 : -1;
    if (right.finishedAt === null) return 1;
    return right.finishedAt.getTime() - left.finishedAt.getTime();
  });
}

export async function getFirestoreBookById(db: Firestore, id: string): Promise<FirestoreBookApiDetail | null> {
  const snapshot = await db.doc(`books/${id}`).get();
  if (!snapshot.exists) return null;
  const book = toFirestoreBookData(snapshot.id, snapshot.data() ?? {});
  const postsSnapshot = await db.collection("posts").where("bookId", "==", id).get();
  const posts = postsSnapshot.docs.map((document) => {
    const source = normalizeFirestoreValue(document.data()) as DocumentData;
    const post = Object.fromEntries(Object.entries(source).filter(([key]) => key !== "tagIds"));
    return {
      ...post,
      id: document.id,
      createdAt: toDate(source.createdAt, "createdAt"),
      updatedAt: toDate(source.updatedAt, "updatedAt"),
    };
  });
  return { ...book, posts };
}

export async function getFirestoreBookBySlug(db: Firestore, slug: string): Promise<FirestoreBookDetail | null> {
  const snapshot = await db.collection("books").where("slug", "==", slug).limit(1).get();
  const document = snapshot.docs[0];
  if (!document) return null;
  const book = toFirestoreBook(document);
  return { ...book, posts: await getFirestoreBookPosts(db, document.id) };
}

async function getFirestoreSeriesPostDocuments(
  db: Firestore,
  seriesId: string
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const snapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .where("seriesId", "==", seriesId)
    .orderBy("createdAt", "asc")
    .get();

  return snapshot.docs.filter((document) => isPublicPostSlug(String(document.get("slug"))));
}

async function getFirestorePublicSeriesPostCount(db: Firestore, seriesId: string): Promise<number> {
  const snapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .where("seriesId", "==", seriesId)
    .select("slug")
    .get();

  return snapshot.docs.filter((document) => isPublicPostSlug(String(document.get("slug")))).length;
}

function toFirestoreSeriesPost(document: QueryDocumentSnapshot<DocumentData>): FirestoreSeriesPublicPost {
  const source = normalizeFirestoreValue(document.data()) as DocumentData;
  if (typeof source.slug !== "string" || typeof source.title !== "string" || typeof source.content !== "string") {
    throw new Error("Firestore Post has invalid series detail fields.");
  }
  if (source.type !== "LONG" && source.type !== "SHORT") {
    throw new Error("Firestore Post has an invalid type field.");
  }

  return {
    id: document.id,
    slug: source.slug,
    title: source.title,
    excerpt: typeof source.excerpt === "string" ? source.excerpt : null,
    content: source.content,
    type: source.type,
    thumbnail: typeof source.thumbnail === "string" ? source.thumbnail : null,
    createdAt: toDate(source.createdAt, "createdAt"),
  };
}

async function findPostSnapshot(
  db: Firestore,
  slug: string,
  options: { includeSubSlug?: boolean; type?: "LONG" | "SHORT" } = {}
): Promise<QueryDocumentSnapshot<DocumentData> | null> {
  const fields = options.includeSubSlug ? ["slug", "subSlug"] : ["slug"];
  for (const field of fields) {
    let query = db.collection("posts").where("published", "==", true).where(field, "==", slug);
    if (options.type) query = query.where("type", "==", options.type);
    const snapshot = await query.limit(1).get();
    if (snapshot.docs[0]) return snapshot.docs[0];
  }
  return null;
}

async function getDocumentData(db: Firestore, path: string): Promise<DocumentData | null> {
  const snapshot = await db.doc(path).get();
  return snapshot.exists ? (normalizeFirestoreValue(snapshot.data()) as DocumentData) : null;
}

async function getTagNames(db: Firestore, tagIds: string[]): Promise<Array<{ name: string }>> {
  const tags = await Promise.all(tagIds.map((tagId) => getDocumentData(db, `tags/${tagId}`)));
  if (tags.some((tag) => !tag || typeof tag.name !== "string")) {
    throw new Error("Firestore Post contains a missing Tag reference.");
  }
  return tags.map((tag) => ({ name: tag!.name as string }));
}

async function getPostDetail(
  db: Firestore,
  document: QueryDocumentSnapshot<DocumentData>
): Promise<PostDetailWithRelations> {
  const source = normalizeFirestoreValue(document.data()) as DocumentData;
  const tagIds = Array.isArray(source.tagIds) ? (source.tagIds as string[]) : [];
  const [series, tags, linkedShortPost, linkedLongSnapshot] = await Promise.all([
    typeof source.seriesId === "string" ? getDocumentData(db, `series/${source.seriesId}`) : Promise.resolve(null),
    getTagNames(db, tagIds),
    typeof source.linkedShortPostId === "string"
      ? getDocumentData(db, `posts/${source.linkedShortPostId}`)
      : Promise.resolve(null),
    db.collection("posts").where("linkedShortPostId", "==", document.id).limit(1).get(),
  ]);
  const linkedLongData = linkedLongSnapshot.docs[0]
    ? (normalizeFirestoreValue(linkedLongSnapshot.docs[0].data()) as Record<string, unknown>)
    : null;
  const linkedShortData = linkedShortPost as Record<string, unknown> | null;
  const post = Object.fromEntries(Object.entries(source).filter(([key]) => key !== "tagIds")) as DocumentData;

  return {
    ...post,
    createdAt: toDate(post.createdAt, "createdAt"),
    updatedAt: toDate(post.updatedAt, "updatedAt"),
    series,
    tags,
    linkedShortPost:
      linkedShortData && typeof linkedShortData.slug === "string" && typeof linkedShortData.title === "string"
        ? { slug: linkedShortData.slug, title: linkedShortData.title }
        : null,
    linkedLongPost:
      linkedLongData && typeof linkedLongData.slug === "string" && typeof linkedLongData.title === "string"
        ? { slug: linkedLongData.slug, title: linkedLongData.title }
        : null,
  } as PostDetailWithRelations;
}

export async function getFirestoreSeriesList(db: Firestore): Promise<SeriesWithPostCount[]> {
  const snapshot = await db.collection("series").orderBy("createdAt", "desc").get();

  return Promise.all(
    snapshot.docs.map(async (document) => {
      const source = normalizeFirestoreValue(document.data()) as DocumentData;
      const postsCount = await db.collection("posts").where("seriesId", "==", document.id).count().get();

      return {
        ...source,
        id: document.id,
        createdAt: toDate(source.createdAt, "createdAt"),
        updatedAt: toDate(source.updatedAt, "updatedAt"),
        _count: { posts: postsCount.data().count },
      } as SeriesWithPostCount;
    })
  );
}

export async function getFirestorePublicSeriesList(db: Firestore): Promise<FirestoreSeriesSummary[]> {
  const snapshot = await db.collection("series").orderBy("updatedAt", "desc").get();

  return Promise.all(
    snapshot.docs.map(async (document) => {
      const series = toFirestoreSeries(document);
      const postsCount = await getFirestorePublicSeriesPostCount(db, document.id);
      return { ...series, _count: { posts: postsCount } };
    })
  );
}

export async function getFirestoreSeriesBySlug(db: Firestore, slug: string): Promise<FirestoreSeriesDetail | null> {
  const snapshot = await db.collection("series").where("slug", "==", slug).limit(1).get();
  const document = snapshot.docs[0];
  if (!document) return null;

  const series = toFirestoreSeries(document);
  const posts = await getFirestoreSeriesPostDocuments(db, document.id);
  return { ...series, posts: posts.map(toFirestoreSeriesPost) };
}

export async function getFirestoreSitemapData(db: Firestore): Promise<{
  posts: FirestoreSitemapPost[];
  series: FirestoreSitemapSeries[];
  tags: FirestoreSitemapTag[];
}> {
  const [postSnapshot, seriesSnapshot, tagSnapshot] = await Promise.all([
    db
      .collection("posts")
      .where("published", "==", true)
      .select("slug", "content", "updatedAt", "type", "seriesId", "tagIds")
      .get(),
    db.collection("series").select("slug", "updatedAt").get(),
    db.collection("tags").select("name", "updatedAt").get(),
  ]);

  const posts = postSnapshot.docs
    .filter((document) => isPublicPostSlug(String(document.get("slug"))))
    .map((document) => {
      const source = document.data();
      if (typeof source.slug !== "string" || typeof source.content !== "string") {
        throw new Error("Firestore Post has invalid sitemap fields.");
      }
      if (source.type !== "LONG" && source.type !== "SHORT") {
        throw new Error("Firestore Post has an invalid type field.");
      }

      return {
        slug: source.slug,
        content: source.content,
        updatedAt: toDate(source.updatedAt, "updatedAt"),
        type: source.type,
        seriesId: typeof source.seriesId === "string" ? source.seriesId : null,
        tagIds: Array.isArray(source.tagIds)
          ? source.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
          : [],
      };
    });

  const series = seriesSnapshot.docs.map((document) => {
    const source = document.data();
    if (typeof source.slug !== "string") throw new Error("Firestore Series has an invalid slug field.");
    return { id: document.id, slug: source.slug, updatedAt: toDate(source.updatedAt, "updatedAt") };
  });

  const tags = tagSnapshot.docs.map((document) => {
    const source = document.data();
    if (typeof source.name !== "string") throw new Error("Firestore Tag has an invalid name field.");
    return { id: document.id, name: source.name, updatedAt: toDate(source.updatedAt, "updatedAt") };
  });

  return { posts, series, tags };
}

export async function getFirestoreFeedPosts(db: Firestore, limit = 20): Promise<FirestoreFeedPost[]> {
  const documents: QueryDocumentSnapshot<DocumentData>[] = [];
  let pageLimit = limit;
  let query = db.collection("posts").where("published", "==", true).orderBy("createdAt", "desc").limit(pageLimit);

  while (documents.length < limit) {
    const snapshot = await query.get();
    for (const document of snapshot.docs) {
      if (isPublicPostSlug(String(document.get("slug")))) documents.push(document);
      if (documents.length === limit) break;
    }

    if (snapshot.docs.length < pageLimit || documents.length === limit) break;
    pageLimit = limit - documents.length;
    query = query.startAfter(snapshot.docs[snapshot.docs.length - 1]).limit(pageLimit);
  }

  return Promise.all(
    documents.map(async (document) => {
      const source = document.data();
      if (typeof source.slug !== "string" || typeof source.title !== "string") {
        throw new Error("Firestore Post has invalid feed fields.");
      }
      if (source.type !== "LONG" && source.type !== "SHORT") {
        throw new Error("Firestore Post has an invalid type field.");
      }

      const tagIds = Array.isArray(source.tagIds)
        ? source.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
        : [];
      const tags = await getTagNames(db, tagIds);

      return {
        slug: source.slug,
        title: source.title,
        excerpt: typeof source.excerpt === "string" ? source.excerpt : null,
        createdAt: toDate(source.createdAt, "createdAt"),
        type: source.type,
        tags: tags.map((tag) => tag.name),
      };
    })
  );
}

export async function getFirestorePublicPostArchivePage(
  db: Firestore,
  input: { type?: "LONG" | "SHORT"; page: number; limit: number; sortBy?: "asc" | "desc" }
): Promise<{
  posts: FirestorePostArchiveItem[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const page = Number.isFinite(input.page) && input.page >= 1 ? Math.floor(input.page) : 1;
  const limit = Number.isFinite(input.limit) && input.limit >= 1 ? Math.floor(input.limit) : 1;
  const skip = (page - 1) * limit;
  let baseQuery: Query<DocumentData> = db.collection("posts").where("published", "==", true);
  if (input.type) baseQuery = baseQuery.where("type", "==", input.type);
  const direction = input.sortBy === "asc" ? "asc" : "desc";

  const [allCount, suppressedCounts] = await Promise.all([
    baseQuery.count().get(),
    Promise.all(PUBLICLY_SUPPRESSED_POST_SLUGS.map((slug) => baseQuery.where("slug", "==", slug).count().get())),
  ]);
  const total = Math.max(
    0,
    allCount.data().count - suppressedCounts.reduce((sum, snapshot) => sum + snapshot.data().count, 0)
  );
  const targetCount = skip + limit;
  const indexDocuments: QueryDocumentSnapshot<DocumentData>[] = [];
  let scanLimit = Math.min(100, targetCount + PUBLICLY_SUPPRESSED_POST_SLUGS.length);
  let query = baseQuery.orderBy("createdAt", direction).select("slug", "createdAt").limit(scanLimit);

  while (indexDocuments.length < targetCount) {
    const snapshot = await query.get();
    for (const document of snapshot.docs) {
      if (isPublicPostSlug(String(document.get("slug")))) indexDocuments.push(document);
      if (indexDocuments.length === targetCount) break;
    }

    if (snapshot.docs.length < scanLimit || indexDocuments.length === targetCount) break;
    scanLimit = Math.min(100, targetCount - indexDocuments.length + PUBLICLY_SUPPRESSED_POST_SLUGS.length);
    query = query.startAfter(snapshot.docs[snapshot.docs.length - 1]).limit(scanLimit);
  }

  const pageDocuments = indexDocuments.slice(skip, skip + limit);
  const posts = await Promise.all(
    pageDocuments.map(async (document) => {
      const snapshot = await document.ref.get();
      const source = snapshot.data();
      if (!snapshot.exists || !source) throw new Error("Firestore Post disappeared during archive lookup.");
      if (typeof source.slug !== "string" || typeof source.title !== "string" || typeof source.content !== "string") {
        throw new Error("Firestore Post has invalid archive fields.");
      }
      if (source.type !== "LONG" && source.type !== "SHORT") {
        throw new Error("Firestore Post has an invalid type field.");
      }

      const tagIds = Array.isArray(source.tagIds)
        ? source.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
        : [];
      const [tags, seriesData] = await Promise.all([
        getTagNames(db, tagIds),
        typeof source.seriesId === "string" ? getDocumentData(db, `series/${source.seriesId}`) : Promise.resolve(null),
      ]);
      const series =
        seriesData &&
        typeof seriesData.id === "string" &&
        typeof seriesData.name === "string" &&
        typeof seriesData.slug === "string"
          ? { id: seriesData.id, name: seriesData.name, slug: seriesData.slug }
          : null;

      return {
        id: snapshot.id,
        slug: source.slug,
        subSlug: typeof source.subSlug === "string" ? source.subSlug : null,
        title: source.title,
        excerpt: typeof source.excerpt === "string" ? source.excerpt : null,
        content: source.content,
        thumbnail: typeof source.thumbnail === "string" ? source.thumbnail : null,
        tags: tags.map((tag) => tag.name),
        type: source.type,
        published: true as const,
        createdAt: toDate(source.createdAt, "createdAt"),
        updatedAt: toDate(source.updatedAt, "updatedAt"),
        series,
      };
    })
  );

  return {
    posts,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

export async function getFirestorePublicPostArchive(db: Firestore): Promise<FirestorePostArchiveItem[]> {
  const pageSize = 100;
  const firstPage = await getFirestorePublicPostArchivePage(db, { page: 1, limit: pageSize });
  const posts = [...firstPage.posts];

  for (let page = 2; page <= firstPage.pagination.totalPages; page++) {
    const nextPage = await getFirestorePublicPostArchivePage(db, { page, limit: pageSize });
    posts.push(...nextPage.posts);
  }

  return posts;
}

export async function getFirestorePublicPostsBySlugs(
  db: Firestore,
  slugs: string[]
): Promise<Array<Pick<FirestorePostArchiveItem, "id" | "slug" | "title" | "createdAt">>> {
  const documents = await Promise.all([...new Set(slugs)].map((slug) => findPostSnapshot(db, slug, { type: "LONG" })));

  return documents.flatMap((document) => {
    if (!document) return [];
    const source = document.data();
    if (!isPublicPostSlug(String(source.slug)) || typeof source.title !== "string") return [];
    return [
      {
        id: document.id,
        slug: String(source.slug),
        title: source.title,
        createdAt: toDate(source.createdAt, "createdAt"),
      },
    ];
  });
}

export async function getFirestoreIndexablePostCount(db: Firestore, type: "LONG" | "SHORT"): Promise<number> {
  const snapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .where("type", "==", type)
    .select("slug", "content")
    .get();

  return snapshot.docs.filter(
    (document) =>
      isPublicPostSlug(String(document.get("slug"))) &&
      typeof document.get("content") === "string" &&
      isPostIndexable(type, String(document.get("content")))
  ).length;
}

export async function getFirestorePublicTagList(db: Firestore): Promise<FirestoreTagListItem[]> {
  const [tagSnapshot, postSnapshot] = await Promise.all([
    db.collection("tags").select("name", "slug").get(),
    db.collection("posts").where("published", "==", true).select("slug", "content", "type", "tagIds").get(),
  ]);
  const publicPosts = postSnapshot.docs.filter((document) => {
    const source = document.data();
    return (
      isPublicPostSlug(String(source.slug)) &&
      (source.type === "LONG" || source.type === "SHORT") &&
      typeof source.content === "string"
    );
  });

  const tags = tagSnapshot.docs.map((document) => {
    const source = document.data();
    if (typeof source.name !== "string" || typeof source.slug !== "string") {
      throw new Error("Firestore Tag has invalid name or slug fields.");
    }
    const relatedPosts = publicPosts.filter(
      (post) => Array.isArray(post.get("tagIds")) && (post.get("tagIds") as unknown[]).includes(document.id)
    );
    const indexableCount = relatedPosts.filter((post) =>
      isPostIndexable(post.get("type") as "LONG" | "SHORT", String(post.get("content")))
    ).length;

    return {
      id: document.id,
      slug: source.slug,
      tag: source.name,
      count: indexableCount,
      totalCount: relatedPosts.length,
    };
  });

  return tags
    .filter((tag) => tag.count > 0)
    .sort((left, right) => right.totalCount - left.totalCount)
    .map((tag) => ({ id: tag.id, slug: tag.slug, tag: tag.tag, count: tag.count }));
}

export async function getFirestoreTagPageData(db: Firestore, tagName: string): Promise<FirestoreTagPageData | null> {
  const tagSnapshot = await db.collection("tags").where("name", "==", tagName).limit(1).get();
  const tagDocument = tagSnapshot.docs[0];
  if (!tagDocument) return null;

  const tagData = tagDocument.data();
  if (typeof tagData.name !== "string" || typeof tagData.slug !== "string") {
    throw new Error("Firestore Tag has invalid name or slug fields.");
  }

  const postsSnapshot = await db
    .collection("posts")
    .where("published", "==", true)
    .where("tagIds", "array-contains", tagDocument.id)
    .orderBy("createdAt", "desc")
    .get();
  const postDocuments = postsSnapshot.docs.filter((document) => isPublicPostSlug(String(document.get("slug"))));
  const posts = await Promise.all(
    postDocuments.map(async (document) => {
      const source = document.data();
      if (typeof source.slug !== "string" || typeof source.title !== "string" || typeof source.content !== "string") {
        throw new Error("Firestore Post has invalid tag page fields.");
      }
      if (source.type !== "LONG" && source.type !== "SHORT") {
        throw new Error("Firestore Post has an invalid type field.");
      }
      const tagIds = Array.isArray(source.tagIds)
        ? source.tagIds.filter((tagId): tagId is string => typeof tagId === "string")
        : [];
      const [tags, seriesData] = await Promise.all([
        getTagNames(db, tagIds),
        typeof source.seriesId === "string" ? getDocumentData(db, `series/${source.seriesId}`) : Promise.resolve(null),
      ]);
      const series =
        seriesData &&
        typeof seriesData.id === "string" &&
        typeof seriesData.name === "string" &&
        typeof seriesData.slug === "string"
          ? { id: seriesData.id, name: seriesData.name, slug: seriesData.slug }
          : null;
      return {
        id: document.id,
        title: source.title,
        slug: source.slug,
        subSlug: typeof source.subSlug === "string" ? source.subSlug : null,
        excerpt: typeof source.excerpt === "string" ? source.excerpt : null,
        content: source.content,
        thumbnail: typeof source.thumbnail === "string" ? source.thumbnail : null,
        type: source.type,
        published: true as const,
        createdAt: toDate(source.createdAt, "createdAt"),
        updatedAt: toDate(source.updatedAt, "updatedAt"),
        tags: tags.map((tag) => tag.name),
        series,
      };
    })
  );

  return {
    id: tagDocument.id,
    name: tagData.name,
    slug: tagData.slug,
    indexablePostCount: posts.filter((post) => isPostIndexable(post.type, post.content)).length,
    posts,
  };
}

export async function getFirestorePostBySlug(
  db: Firestore,
  slug: string,
  options: { includeSubSlug?: boolean; type?: "LONG" | "SHORT" } = {}
): Promise<PostDetailWithRelations | null> {
  const document = await findPostSnapshot(db, slug, options);
  return document ? getPostDetail(db, document) : null;
}

export async function getFirestorePublishedPostIdBySlug(
  db: Firestore,
  slug: string,
  options: { includeSubSlug?: boolean; type?: "LONG" | "SHORT" } = {}
): Promise<string | null> {
  const document = await findPostSnapshot(db, slug, options);
  return document ? document.id : null;
}

export async function getFirestorePublishedPostRedirectTarget(
  db: Firestore,
  slug: string
): Promise<{ slug: string; type: "LONG" | "SHORT" } | null> {
  const document = await findPostSnapshot(db, slug, { includeSubSlug: true });
  if (!document) return null;
  const post = document.data();
  return { slug: String(post.slug), type: post.type as "LONG" | "SHORT" };
}

export async function getFirestorePostOpenGraphData(
  db: Firestore,
  slug: string,
  type: "LONG" | "SHORT"
): Promise<{ title: string; thumbnail: string | null } | null> {
  const document = await findPostSnapshot(db, slug, { includeSubSlug: true, type });
  if (!document) return null;
  const post = document.data();
  return { title: String(post.title), thumbnail: typeof post.thumbnail === "string" ? post.thumbnail : null };
}

function toSeriesPost(document: QueryDocumentSnapshot<DocumentData>): FirestoreSeriesPost {
  const post = document.data();
  return {
    slug: String(post.slug),
    title: String(post.title),
    createdAt: toDate(post.createdAt, "createdAt"),
  };
}

export async function getFirestoreSeriesPosts(
  db: Firestore,
  seriesId: string | null,
  filterByShortType = false
): Promise<FirestoreSeriesPost[]> {
  if (!seriesId) return [];
  let query = db.collection("posts").where("published", "==", true).where("seriesId", "==", seriesId);
  if (filterByShortType) query = query.where("type", "==", "SHORT");
  const snapshot = await query.orderBy("createdAt", "asc").get();
  return snapshot.docs.map(toSeriesPost).filter((post) => isPublicPostSlug(post.slug));
}

async function getAdjacentPost(
  db: Firestore,
  input: { createdAt: Date; direction: "before" | "after"; type?: "SHORT"; seriesId?: string | null }
): Promise<{ slug: string; title: string } | null> {
  const ascending = input.direction === "after";
  let query: Query<DocumentData> = db.collection("posts").where("published", "==", true);
  if (input.seriesId) query = query.where("seriesId", "==", input.seriesId);
  if (input.type) query = query.where("type", "==", input.type);
  query = query
    .where("createdAt", ascending ? ">" : "<", input.createdAt)
    .orderBy("createdAt", ascending ? "asc" : "desc")
    .limit(20);

  while (true) {
    const snapshot = await query.get();
    const publicPost = snapshot.docs.find((document) => isPublicPostSlug(String(document.get("slug"))));
    if (publicPost) return { slug: String(publicPost.get("slug")), title: String(publicPost.get("title")) };
    if (snapshot.docs.length < 20) return null;
    query = query.startAfter(snapshot.docs[snapshot.docs.length - 1]);
  }
}

export async function getFirestorePrevNextPosts(
  db: Firestore,
  createdAt: Date,
  seriesId: string | null,
  currentSlug: string,
  filterByShortType: boolean
): Promise<{ prevPost: { slug: string; title: string } | null; nextPost: { slug: string; title: string } | null }> {
  if (seriesId) {
    const seriesPosts = await getFirestoreSeriesPosts(db, seriesId, filterByShortType);
    const currentIndex = seriesPosts.findIndex((post) => post.slug === currentSlug);
    const [previousFallback, nextFallback] = await Promise.all([
      currentIndex <= 0
        ? getAdjacentPost(db, {
            createdAt,
            direction: "before",
            ...(filterByShortType ? { type: "SHORT" as const } : {}),
          })
        : Promise.resolve(null),
      currentIndex >= seriesPosts.length - 1 || currentIndex < 0
        ? getAdjacentPost(db, {
            createdAt,
            direction: "after",
            ...(filterByShortType ? { type: "SHORT" as const } : {}),
          })
        : Promise.resolve(null),
    ]);
    return {
      prevPost: currentIndex > 0 ? seriesPosts[currentIndex - 1] : previousFallback,
      nextPost:
        currentIndex >= 0 && currentIndex < seriesPosts.length - 1 ? seriesPosts[currentIndex + 1] : nextFallback,
    };
  }

  const [prevPost, nextPost] = await Promise.all([
    getAdjacentPost(db, {
      createdAt,
      direction: "before",
      ...(filterByShortType ? { type: "SHORT" as const } : {}),
    }),
    getAdjacentPost(db, {
      createdAt,
      direction: "after",
      ...(filterByShortType ? { type: "SHORT" as const } : {}),
    }),
  ]);
  return { prevPost, nextPost };
}

export async function getFirestoreRelatedPosts(
  db: Firestore,
  tagNames: string[],
  currentSlug: string,
  filterByShortType: boolean
): Promise<FirestoreRelatedPost[]> {
  if (tagNames.length === 0) return [];
  const tagSnapshots = await Promise.all(
    Array.from({ length: Math.ceil(tagNames.length / 30) }, (_, index) =>
      db
        .collection("tags")
        .where("name", "in", tagNames.slice(index * 30, (index + 1) * 30))
        .get()
    )
  );
  const tagIds = tagSnapshots.flatMap((snapshot) => snapshot.docs.map((document) => document.id));
  if (tagIds.length === 0) return [];

  const postSnapshots = await Promise.all(
    Array.from({ length: Math.ceil(tagIds.length / 30) }, (_, index) => {
      let query: Query<DocumentData> = db
        .collection("posts")
        .where("published", "==", true)
        .where("tagIds", "array-contains-any", tagIds.slice(index * 30, (index + 1) * 30));
      if (filterByShortType) query = query.where("type", "==", "SHORT");
      return query.orderBy("createdAt", "desc").limit(50).get();
    })
  );
  const candidates = new Map<string, QueryDocumentSnapshot<DocumentData>>();
  for (const snapshot of postSnapshots) {
    for (const document of snapshot.docs) {
      const slug = String(document.get("slug"));
      if (slug !== currentSlug && isPublicPostSlug(slug)) candidates.set(document.id, document);
    }
  }

  const ordered = [...candidates.values()]
    .sort(
      (left, right) =>
        toDate(right.get("createdAt"), "createdAt").getTime() - toDate(left.get("createdAt"), "createdAt").getTime()
    )
    .slice(0, 5);
  return Promise.all(
    ordered.map(async (document) => {
      const post = document.data();
      const tags = await getTagNames(db, Array.isArray(post.tagIds) ? (post.tagIds as string[]) : []);
      return {
        slug: String(post.slug),
        title: String(post.title),
        excerpt: typeof post.excerpt === "string" ? post.excerpt : null,
        createdAt: toDate(post.createdAt, "createdAt"),
        tags: tags.map((tag) => tag.name),
      };
    })
  );
}

export async function getFirestoreShortPostsNav(
  db: Firestore,
  createdAt: Date,
  currentSlug: string,
  postType: string
): Promise<{
  prevShortPost: { slug: string; title: string } | null;
  nextShortPost: { slug: string; title: string } | null;
}> {
  if (postType !== "SHORT") return { prevShortPost: null, nextShortPost: null };
  const [prevShortPost, nextShortPost] = await Promise.all([
    getAdjacentPost(db, { createdAt, direction: "before", type: "SHORT" }),
    getAdjacentPost(db, { createdAt, direction: "after", type: "SHORT" }),
  ]);
  const isCurrent = (post: { slug: string; title: string } | null) => (post?.slug === currentSlug ? null : post);
  return { prevShortPost: isCurrent(prevShortPost), nextShortPost: isCurrent(nextShortPost) };
}
