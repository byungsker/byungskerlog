import { createHash, randomUUID } from "node:crypto";
import {
  Timestamp,
  type DocumentData,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

export interface FirestoreDateRange {
  gte: Date;
  lt: Date;
}

export interface FirestoreReadingStats {
  sessions: number;
  completed: number;
  averageDepth: number;
}

export interface FirestorePostViewerPage {
  post: { id: string; title: string };
  summary: {
    uniqueVisitorCount: number;
    uniqueIpCount: number;
    viewRecords: number;
    viewRecordsWithIp: number;
    viewRecordsWithoutIp: number;
  };
  records: Array<{
    ipAddress: string | null;
    visitorId: string | null;
    userAgent: string | null;
    viewedAt: Date;
  }>;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

interface PostViewSource {
  postId: string;
  visitorId: string | null;
  ipAddress: string | null;
  viewedAt: Date | Timestamp;
}

interface VisitorRollup {
  id: string;
  postId?: string;
  uniqueVisitorId?: string;
  lastViewedAt: Date;
  postLastViewedAt?: Record<string, Date>;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 40);
}

function resolveVisitorIdentity(
  visitorId: string | null | undefined,
  ipAddress: string | null | undefined
): string | null {
  if (visitorId) return visitorId;
  const normalizedIp = ipAddress?.trim() ?? "";
  return normalizedIp && normalizedIp !== "unknown" ? normalizedIp : null;
}

function toDate(value: Date | Timestamp): Date {
  return value instanceof Date ? value : value.toDate();
}

function laterDate(previous: Date | undefined, next: Date): Date {
  return previous && previous.getTime() > next.getTime() ? previous : next;
}

export function buildVisitorRollups(rows: PostViewSource[]): {
  postViewVisitors: VisitorRollup[];
  uniqueVisitors: VisitorRollup[];
} {
  const perPost = new Map<string, VisitorRollup>();
  const global = new Map<string, VisitorRollup>();

  for (const row of rows) {
    const identity = resolveVisitorIdentity(row.visitorId, row.ipAddress);
    if (!identity) continue;

    const viewedAt = toDate(row.viewedAt);
    const postVisitorId = hash(`${row.postId}\0${identity}`);
    const postVisitor = perPost.get(postVisitorId);
    const visitorId = hash(identity);
    perPost.set(postVisitorId, {
      id: postVisitorId,
      postId: row.postId,
      uniqueVisitorId: visitorId,
      lastViewedAt: laterDate(postVisitor?.lastViewedAt, viewedAt),
    });

    const visitor = global.get(visitorId);
    const postLastViewedAt = { ...(visitor?.postLastViewedAt ?? {}) };
    postLastViewedAt[row.postId] = laterDate(postLastViewedAt[row.postId], viewedAt);
    global.set(visitorId, {
      id: visitorId,
      lastViewedAt: Object.values(postLastViewedAt).reduce(laterDate),
      postLastViewedAt,
    });
  }

  return { postViewVisitors: [...perPost.values()], uniqueVisitors: [...global.values()] };
}

async function aggregateCount(query: Query<DocumentData>): Promise<number> {
  const snapshot = await query.count().get();
  return snapshot.data().count;
}

async function mapInBatches<T, R>(items: T[], batchSize: number, mapper: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (let offset = 0; offset < items.length; offset += batchSize) {
    const batch = items.slice(offset, offset + batchSize);
    results.push(...(await Promise.all(batch.map(mapper))));
  }
  return results;
}

async function getFirestorePostViewCountsForDateRange(
  db: Firestore,
  postIds: string[],
  dateRange: FirestoreDateRange
): Promise<Array<{ postId: string; count: number }>> {
  const counts: Array<{ postId: string; count: number }> = [];
  for (let offset = 0; offset < postIds.length; offset += 30) {
    const batchIds = postIds.slice(offset, offset + 30);
    const snapshot = await db
      .collection("postViews")
      .where("postId", "in", batchIds)
      .where("viewedAt", ">=", dateRange.gte)
      .where("viewedAt", "<", dateRange.lt)
      .select("postId", "visitorId", "ipAddress")
      .get();
    const identitiesByPost = new Map(batchIds.map((postId) => [postId, new Set<string>()]));

    for (const document of snapshot.docs) {
      const source = document.data();
      const postId = typeof source.postId === "string" ? source.postId : null;
      const identity = resolveVisitorIdentity(
        typeof source.visitorId === "string" ? source.visitorId : null,
        typeof source.ipAddress === "string" ? source.ipAddress : null
      );
      if (!postId || !identity) continue;
      identitiesByPost.get(postId)?.add(identity);
    }

    counts.push(...batchIds.map((postId) => ({ postId, count: identitiesByPost.get(postId)?.size ?? 0 })));
  }
  return counts;
}

export async function recordFirestorePostView(
  db: Firestore,
  input: {
    id?: string;
    postId: string;
    visitorId?: string | null;
    ipAddress?: string | null;
    userAgent?: string | null;
    viewedAt?: Date;
  }
): Promise<void> {
  const eventRef = input.id ? db.doc(`postViews/${input.id}`) : db.collection("postViews").doc();
  const viewedAt = input.viewedAt ?? new Date();
  const identity = resolveVisitorIdentity(input.visitorId, input.ipAddress);
  const uniqueVisitorId = identity ? hash(identity) : null;
  const postVisitorRef = identity ? db.doc(`postViewVisitors/${hash(`${input.postId}\0${identity}`)}`) : null;
  const uniqueVisitorRef = uniqueVisitorId ? db.doc(`uniqueVisitors/${uniqueVisitorId}`) : null;

  await db.runTransaction(async (transaction) => {
    const [postVisitorSnapshot, uniqueVisitorSnapshot] = await Promise.all([
      postVisitorRef ? transaction.get(postVisitorRef) : Promise.resolve(null),
      uniqueVisitorRef ? transaction.get(uniqueVisitorRef) : Promise.resolve(null),
    ]);

    transaction.create(eventRef, {
      id: eventRef.id,
      postId: input.postId,
      viewedAt,
      visitorId: input.visitorId ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
    });

    if (postVisitorRef && uniqueVisitorRef && uniqueVisitorId) {
      const postLastViewedAt = postVisitorSnapshot?.get("lastViewedAt") as Timestamp | undefined;
      const storedByPost =
        (uniqueVisitorSnapshot?.get("postLastViewedAt") as Record<string, Timestamp> | undefined) ?? {};
      const nextTimestamp = Timestamp.fromDate(viewedAt);
      const postTimestamp =
        postLastViewedAt && postLastViewedAt.toMillis() > nextTimestamp.toMillis() ? postLastViewedAt : nextTimestamp;
      const previousPostTimestamp = storedByPost[input.postId];
      const currentPostTimestamp =
        previousPostTimestamp && previousPostTimestamp.toMillis() > nextTimestamp.toMillis()
          ? previousPostTimestamp
          : nextTimestamp;
      const nextByPost = { ...storedByPost, [input.postId]: currentPostTimestamp };
      const globalTimestamp = Object.values(nextByPost).reduce(
        (latest, candidate) => {
          if (!latest) return candidate;
          return latest.toMillis() >= candidate.toMillis() ? latest : candidate;
        },
        undefined as Timestamp | undefined
      );

      transaction.set(postVisitorRef, {
        postId: input.postId,
        uniqueVisitorId,
        lastViewedAt: postTimestamp,
      });
      transaction.set(uniqueVisitorRef, { lastViewedAt: globalTimestamp, postLastViewedAt: nextByPost });
    }
  });
}

export async function getFirestoreDistinctPostViewers(
  db: Firestore,
  postId: string,
  dateRange?: FirestoreDateRange
): Promise<number> {
  if (dateRange) {
    const [result] = await getFirestorePostViewCountsForDateRange(db, [postId], dateRange);
    return result?.count ?? 0;
  }
  return aggregateCount(db.collection("postViewVisitors").where("postId", "==", postId));
}

export async function getFirestoreDistinctPostViewCounts(
  db: Firestore,
  postIds: string[],
  dateRange?: FirestoreDateRange
): Promise<Array<{ postId: string; count: number }>> {
  if (dateRange) return getFirestorePostViewCountsForDateRange(db, postIds, dateRange);
  return mapInBatches(postIds, 20, async (postId) => ({
    postId,
    count: await getFirestoreDistinctPostViewers(db, postId),
  }));
}

export async function getFirestoreDistinctPostViewStats(
  db: Firestore,
  postIds: string[],
  dailyRange: FirestoreDateRange
): Promise<Array<{ postId: string; totalViews: number; dailyViews: number }>> {
  const [totals, dailyCounts] = await Promise.all([
    getFirestoreDistinctPostViewCounts(db, postIds),
    getFirestoreDistinctPostViewCounts(db, postIds, dailyRange),
  ]);
  const dailyByPost = new Map(dailyCounts.map((row) => [row.postId, row.count]));
  return totals.map((row) => ({
    postId: row.postId,
    totalViews: row.count,
    dailyViews: dailyByPost.get(row.postId) ?? 0,
  }));
}

export async function getFirestoreDistinctPostViewWindowStats(
  db: Firestore,
  postId: string,
  since: { daily: Date; weekly: Date; monthly: Date }
): Promise<{ totalViews: number; dailyViews: number; weeklyViews: number; monthlyViews: number }> {
  const postVisitors = db.collection("postViewVisitors").where("postId", "==", postId);
  const [totalViews, recentViews] = await Promise.all([
    aggregateCount(postVisitors),
    db
      .collection("postViews")
      .where("postId", "==", postId)
      .where("viewedAt", ">=", since.monthly)
      .select("visitorId", "ipAddress", "viewedAt")
      .get(),
  ]);
  const windows = {
    daily: new Set<string>(),
    weekly: new Set<string>(),
    monthly: new Set<string>(),
  };
  for (const document of recentViews.docs) {
    const source = document.data();
    const identity = resolveVisitorIdentity(
      typeof source.visitorId === "string" ? source.visitorId : null,
      typeof source.ipAddress === "string" ? source.ipAddress : null
    );
    if (!identity) continue;
    const viewedAt = toDate(source.viewedAt);
    windows.monthly.add(identity);
    if (viewedAt >= since.weekly) windows.weekly.add(identity);
    if (viewedAt >= since.daily) windows.daily.add(identity);
  }
  return {
    totalViews,
    dailyViews: windows.daily.size,
    weeklyViews: windows.weekly.size,
    monthlyViews: windows.monthly.size,
  };
}

export async function getFirestoreDistinctVisitorCounts(
  db: Firestore,
  dateRange?: FirestoreDateRange
): Promise<number> {
  if (!dateRange) return aggregateCount(db.collection("uniqueVisitors"));
  const snapshot = await db
    .collection("postViews")
    .where("viewedAt", ">=", dateRange.gte)
    .where("viewedAt", "<", dateRange.lt)
    .select("visitorId", "ipAddress")
    .get();
  const identities = new Set<string>();
  for (const document of snapshot.docs) {
    const source = document.data();
    const identity = resolveVisitorIdentity(
      typeof source.visitorId === "string" ? source.visitorId : null,
      typeof source.ipAddress === "string" ? source.ipAddress : null
    );
    if (identity) identities.add(identity);
  }
  return identities.size;
}

export async function getFirestorePostViewerPage(
  db: Firestore,
  postId: string,
  input: { page: number; limit: number }
): Promise<FirestorePostViewerPage | null> {
  const postSnapshot = await db.doc(`posts/${postId}`).get();
  if (!postSnapshot.exists) return null;
  const postData = postSnapshot.data();
  if (!postData || typeof postData.title !== "string") {
    throw new Error("Firestore Post has an invalid title field.");
  }

  const viewSnapshot = await db.collection("postViews").where("postId", "==", postId).get();
  const identities = new Set<string>();
  const ipAddresses = new Set<string>();
  const records = viewSnapshot.docs.map((document) => {
    const source = document.data();
    const rawIpAddress = typeof source.ipAddress === "string" ? source.ipAddress : null;
    const ipAddress = rawIpAddress?.trim() || null;
    const validIpAddress = ipAddress && ipAddress !== "unknown" ? ipAddress : null;
    const visitorId = typeof source.visitorId === "string" && source.visitorId !== "" ? source.visitorId : null;
    const identity = visitorId ?? validIpAddress;

    if (identity) identities.add(identity);
    if (validIpAddress) ipAddresses.add(validIpAddress);

    return {
      ipAddress,
      visitorId: typeof source.visitorId === "string" ? source.visitorId.trim() || null : null,
      userAgent: typeof source.userAgent === "string" ? source.userAgent || null : null,
      viewedAt: toDate(source.viewedAt),
    };
  });

  records.sort((left, right) => right.viewedAt.getTime() - left.viewedAt.getTime());
  const total = records.length;
  const totalPages = Math.max(1, Math.ceil(total / input.limit));
  const page = Math.min(input.page, totalPages);
  const skip = (page - 1) * input.limit;
  const viewRecordsWithIp = records.reduce(
    (count, record) => count + (record.ipAddress && record.ipAddress !== "unknown" ? 1 : 0),
    0
  );

  return {
    post: { id: postId, title: postData.title },
    summary: {
      uniqueVisitorCount: identities.size,
      uniqueIpCount: ipAddresses.size,
      viewRecords: total,
      viewRecordsWithIp,
      viewRecordsWithoutIp: total - viewRecordsWithIp,
    },
    records: records.slice(skip, skip + input.limit),
    pagination: { page, limit: input.limit, total, totalPages },
  };
}

export async function upsertFirestoreReadingSession(
  db: Firestore,
  input: {
    id?: string;
    postId: string;
    sessionId: string;
    maxScrollDepth: number;
    readingTime: number;
    completed: boolean;
    createdAt?: Date;
    updatedAt?: Date;
  }
): Promise<void> {
  const documentId = hash(`${input.postId}\0${input.sessionId}`);
  const ref = db.doc(`readingSessions/${documentId}`);
  const now = new Date();

  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(ref);
    const currentDepth = existing.exists ? Number(existing.get("maxScrollDepth") ?? 0) : 0;
    const currentReadingTime = existing.exists ? Number(existing.get("readingTime") ?? 0) : 0;
    transaction.set(ref, {
      id: existing.exists ? existing.get("id") : (input.id ?? randomUUID()),
      postId: input.postId,
      sessionId: input.sessionId,
      maxScrollDepth: Math.max(currentDepth, input.maxScrollDepth),
      readingTime: currentReadingTime + input.readingTime,
      completed: (existing.exists && existing.get("completed") === true) || input.completed,
      createdAt: existing.exists ? existing.get("createdAt") : (input.createdAt ?? now),
      updatedAt: input.updatedAt ?? now,
    });
  });
}

export async function getFirestoreReadingStatsByPost(
  db: Firestore,
  postIds: string[],
  dateRange?: FirestoreDateRange
): Promise<Map<string, FirestoreReadingStats>> {
  const stats = new Map<string, FirestoreReadingStats>();
  for (let offset = 0; offset < postIds.length; offset += 30) {
    let query = db.collection("readingSessions").where("postId", "in", postIds.slice(offset, offset + 30));
    if (dateRange) query = query.where("createdAt", ">=", dateRange.gte).where("createdAt", "<", dateRange.lt);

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

async function deleteDocuments(db: Firestore, documents: QueryDocumentSnapshot[]): Promise<void> {
  for (let offset = 0; offset < documents.length; offset += 400) {
    const batch = db.batch();
    for (const document of documents.slice(offset, offset + 400)) batch.delete(document.ref);
    await batch.commit();
  }
}

export async function deleteFirestorePostAnalytics(db: Firestore, postId: string): Promise<void> {
  const [views, sessions, visitors] = await Promise.all([
    db.collection("postViews").where("postId", "==", postId).get(),
    db.collection("readingSessions").where("postId", "==", postId).get(),
    db.collection("postViewVisitors").where("postId", "==", postId).get(),
  ]);

  await deleteDocuments(db, views.docs);
  await deleteDocuments(db, sessions.docs);

  for (const visitor of visitors.docs) {
    const uniqueVisitorId = visitor.get("uniqueVisitorId");
    if (typeof uniqueVisitorId !== "string") continue;
    const uniqueVisitorRef = db.doc(`uniqueVisitors/${uniqueVisitorId}`);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(uniqueVisitorRef);
      if (!snapshot.exists) return;
      const storedByPost = (snapshot.get("postLastViewedAt") ?? {}) as Record<string, Timestamp>;
      const remaining = Object.fromEntries(Object.entries(storedByPost).filter(([id]) => id !== postId));
      if (Object.keys(remaining).length === 0) {
        transaction.delete(uniqueVisitorRef);
        return;
      }
      const lastViewedAt = Object.values(remaining).reduce((latest, candidate) =>
        latest.toMillis() >= candidate.toMillis() ? latest : candidate
      );
      transaction.set(uniqueVisitorRef, { lastViewedAt, postLastViewedAt: remaining });
    });
  }

  await deleteDocuments(db, visitors.docs);
}
