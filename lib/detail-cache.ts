import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isPublicPostSlug } from "@/lib/public-post-policy";

export const detailCacheSelect = {
  id: true,
  slug: true,
  subSlug: true,
  published: true,
  type: true,
  seriesId: true,
  createdAt: true,
  linkedShortPostId: true,
  tags: { select: { name: true } },
} as const;

export async function readDetailCacheSnapshot() {
  return prisma.post.findMany({ select: detailCacheSelect });
}

export type DetailCachePost = Awaited<ReturnType<typeof readDetailCacheSnapshot>>[number];

function publicPost(post: DetailCachePost) {
  return post.published && isPublicPostSlug(post.slug);
}

// Both paths matter: the wrong type or alias may already be cached as a redirect/404.
export function invalidatePostPaths(slugs: Iterable<string | null | undefined>) {
  for (const slug of new Set(slugs)) {
    if (!slug) continue;
    revalidatePath(`/posts/${slug}`);
    revalidatePath(`/short/${slug}`);
  }
}

function getAffectedRows(rows: DetailCachePost[], changedIds: Set<string>, seriesIds: Set<string>) {
  const changed = rows.filter((row) => changedIds.has(row.id));
  const publishedRows = rows.filter((row) => row.published);
  const publicRows = publishedRows.filter(publicPost);
  const affected = new Set<DetailCachePost>(changed);

  for (const row of publishedRows) {
    if (row.seriesId && seriesIds.has(row.seriesId)) affected.add(row);
  }

  for (const post of changed) {
    // Linked articles expose each other's slug/title, even if unpublished.
    for (const row of publishedRows) {
      if (row.linkedShortPostId === post.id || post.linkedShortPostId === row.id) affected.add(row);
    }
    if (!publicPost(post)) continue;

    for (const row of publishedRows) {
      if (!isPublicPostSlug(row.slug)) affected.add(row);
    }

    const tags = new Set(post.tags.map((tag) => tag.name));
    for (const row of publishedRows) {
      if ((post.seriesId && row.seriesId === post.seriesId) || row.tags.some((tag) => tags.has(tag.name))) {
        affected.add(row);
      }
    }

    // Inverse of prev/next and SHORT navigation. Include all ties at each
    // adjacent timestamp; series boundaries can fall back to global neighbours.
    const time = post.createdAt.getTime();
    const groups = [publicRows, ...(post.type === "SHORT" ? [publicRows.filter((row) => row.type === "SHORT")] : [])];
    for (const group of groups) {
      let previous = -Infinity;
      let next = Infinity;
      for (const row of group) {
        const timestamp = row.createdAt.getTime();
        if (timestamp < time) previous = Math.max(previous, timestamp);
        if (timestamp > time) next = Math.min(next, timestamp);
      }
      for (const row of group) {
        if ([previous, time, next].includes(row.createdAt.getTime())) affected.add(row);
      }
    }
  }

  return affected;
}

export function affectedDetailSlugs(
  before: DetailCachePost[],
  after: DetailCachePost[],
  changedIds: Iterable<string>,
  changedSeriesIds: Iterable<string> = []
) {
  const ids = new Set(changedIds);
  const seriesIds = new Set(changedSeriesIds);
  const rows = [...getAffectedRows(before, ids, seriesIds), ...getAffectedRows(after, ids, seriesIds)];
  return new Set(rows.flatMap(({ slug, subSlug }) => [slug, subSlug]));
}

// If a write succeeded but reading the new dependency set fails, expire both
// detail route patterns rather than leave a stale published article accessible.
export async function invalidateDetailChanges(
  before: DetailCachePost[],
  changedIds: Iterable<string>,
  changedSeriesIds: Iterable<string> = [],
  explicitSlugs: Iterable<string | null | undefined> = []
) {
  try {
    const after = await readDetailCacheSnapshot();
    invalidatePostPaths([...affectedDetailSlugs(before, after, changedIds, changedSeriesIds), ...explicitSlugs]);
  } catch (error) {
    console.error("Failed to resolve affected article cache paths:", error);
    invalidatePostPaths([...affectedDetailSlugs(before, [], changedIds, changedSeriesIds), ...explicitSlugs]);
    revalidatePath("/posts/[slug]", "page");
    revalidatePath("/short/[slug]", "page");
  }
}
