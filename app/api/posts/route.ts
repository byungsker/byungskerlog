import { NextRequest, NextResponse } from "next/server";
import { readDetailCacheSnapshot, invalidateDetailChanges } from "@/lib/detail-cache";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getUtcDateOnly, parseAnalyticsDateRange } from "@/lib/analytics/date-range";
import { getDistinctPostViewStats } from "@/lib/analytics/post-view-stats";
import { getPublicPostSlugFilter } from "@/lib/public-post-policy";
import { buildPostTagsPayload } from "@/lib/server/post-tags";
import { getAdminFirestore, isFirestoreAnalyticsEnabled, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreReadingStatsByPost } from "@/lib/firebase/firestore-analytics";
import { getFirestorePublicPostArchivePage, getFirestoreTagPageData } from "@/lib/firebase/firestore-content";
import { syncFirestorePostsFromPrisma } from "@/lib/firebase/firestore-content-sync";

async function generateUniqueSlug(baseSlug: string): Promise<string> {
  let slug = baseSlug;
  let counter = 2;

  while (true) {
    const existing = await prisma.post.findFirst({
      where: {
        OR: [{ slug }, { subSlug: slug }],
      },
    });

    if (!existing) {
      return slug;
    }

    slug = `${baseSlug}-${counter}`;
    counter++;
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }
    if (!isAuthorizedAdmin(user)) {
      throw ApiError.forbidden("Administrator access required");
    }

    const body = await request.json();
    const {
      title,
      slug: requestedSlug,
      excerpt,
      content,
      tags,
      published,
      thumbnail,
      seriesId,
      type,
      linkedinContent,
      threadsContent,
      createShortPost,
      shortPostContent,
      shortPostSlug,
    } = body;

    if (!title || !requestedSlug || !content) {
      throw ApiError.validationError("Missing required fields", {
        required: ["title", "slug", "content"],
      });
    }

    const slug = await generateUniqueSlug(requestedSlug);
    const tagsPayload = await buildPostTagsPayload(tags);

    const before = await readDetailCacheSnapshot();
    const post = await prisma.post.create({
      data: {
        title,
        slug,
        excerpt: excerpt || null,
        content,
        tags: tagsPayload,
        type: type || "LONG",
        published: published ?? false,
        thumbnail: thumbnail || null,
        series: seriesId ? { connect: { id: seriesId } } : undefined,
        linkedinContent: linkedinContent || null,
        threadsContent: threadsContent || [],
      },
    });

    const changedIds = [post.id];
    const changedSlugs = [slug];
    try {
      if (type === "LONG" && createShortPost && shortPostContent) {
        const shortSlug = await generateUniqueSlug(shortPostSlug || `${slug}-short`);
        const shortExcerpt = shortPostContent
          .replace(/[#*`\[\]()>\-]/g, "")
          .replace(/\n+/g, " ")
          .trim()
          .substring(0, 200);

        const shortPost = await prisma.post.create({
          data: {
            title,
            slug: shortSlug,
            excerpt: shortExcerpt || null,
            content: shortPostContent,
            tags: tagsPayload,
            type: "SHORT",
            published: true,
            thumbnail: thumbnail || null,
            series: seriesId ? { connect: { id: seriesId } } : undefined,
            linkedinContent: linkedinContent || null,
            threadsContent: threadsContent || [],
          },
        });

        changedIds.push(shortPost.id);
        changedSlugs.push(shortSlug);
        await prisma.post.update({
          where: { id: post.id },
          data: { linkedShortPostId: shortPost.id },
        });
      }
    } finally {
      await invalidateDetailChanges(before, changedIds, [], changedSlugs);
    }

    revalidatePath("/");
    revalidatePath("/posts");
    revalidatePath("/short-posts");
    revalidatePath("/tags");
    revalidatePath("/sitemap.xml");
    revalidatePath("/feed.xml");
    revalidatePostListCaches();
    await syncFirestorePostsFromPrisma(changedIds);

    return NextResponse.json(post, { status: 201 });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      const meta = (error as { meta?: { target?: string[] } }).meta;
      const target = meta?.target?.join(", ") || "unknown field";
      return ApiError.duplicateEntry(`entry (${target})`).toResponse();
    }
    return handleApiError(error, "Failed to create post");
  }
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "20");
    const tag = searchParams.get("tag");
    const includeUnpublishedRequested = searchParams.get("includeUnpublished") === "true";
    const sortBy = searchParams.get("sortBy") || "desc";
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const type = searchParams.get("type");
    const search = searchParams.get("search");
    const user = await getAuthUser();
    const isAdmin = Boolean(user && isAuthorizedAdmin(user));
    let includeUnpublished = false;

    if (includeUnpublishedRequested) {
      if (!user) {
        throw ApiError.unauthorized();
      }
      if (!isAdmin) {
        throw ApiError.forbidden("Administrator access required");
      }
      includeUnpublished = true;
    }

    const skip = (page - 1) * limit;

    type WhereClause = {
      published?: boolean;
      slug?: { notIn: string[] };
      tags?: { some: { name: string } };
      type?: "LONG" | "SHORT";
      createdAt?: {
        gte?: Date;
        lt?: Date;
      };
      OR?: Array<{
        title?: { contains: string; mode: "insensitive" };
        tags?: { some: { name: string } };
        series?: { name: { contains: string; mode: "insensitive" } };
        createdAt?: { gte: Date; lt: Date };
      }>;
    };

    const where: WhereClause = {};

    if (!includeUnpublished) {
      where.published = true;
      where.slug = getPublicPostSlugFilter();
    }

    if (tag) {
      where.tags = { some: { name: tag } };
    }

    if (type && (type === "LONG" || type === "SHORT")) {
      where.type = type;
    }

    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) {
        where.createdAt.gte = new Date(startDate);
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setDate(end.getDate() + 1);
        where.createdAt.lt = end;
      }
    }

    if (search && search.trim()) {
      const searchTerm = search.trim();
      const orConditions: WhereClause["OR"] = [
        { title: { contains: searchTerm, mode: "insensitive" } },
        { tags: { some: { name: searchTerm } } },
        { series: { name: { contains: searchTerm, mode: "insensitive" } } },
      ];

      const datePattern = /^\d{4}[-/]\d{2}[-/]\d{2}$/;
      if (datePattern.test(searchTerm)) {
        const searchDate = new Date(searchTerm.replace(/\//g, "-"));
        if (!isNaN(searchDate.getTime())) {
          const nextDay = new Date(searchDate);
          nextDay.setDate(nextDay.getDate() + 1);
          orConditions.push({
            createdAt: { gte: searchDate, lt: nextDay },
          });
        }
      }

      where.OR = orConditions;
    }

    const publicPostSelect = {
      id: true,
      slug: true,
      subSlug: true,
      title: true,
      excerpt: true,
      content: true,
      thumbnail: true,
      tags: {
        select: { name: true },
      },
      type: true,
      published: true,
      createdAt: true,
      updatedAt: true,
      series: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
    } as const;

    const adminPostSelect = {
      id: true,
      slug: true,
      subSlug: true,
      title: true,
      excerpt: true,
      tags: {
        select: { name: true },
      },
      type: true,
      published: true,
      createdAt: true,
      linkedinUrl: true,
      threadsUrl: true,
    } as const;

    const useFirestoreTagBackend =
      isFirestoreContentBackendEnabled() &&
      Boolean(tag) &&
      !includeUnpublished &&
      !type &&
      !startDate &&
      !endDate &&
      !search?.trim();
    const useFirestoreArchiveBackend =
      isFirestoreContentBackendEnabled() && !includeUnpublished && !tag && !startDate && !endDate && !search?.trim();
    const { total, posts } = await (async () => {
      if (useFirestoreTagBackend && tag) {
        const tagData = await getFirestoreTagPageData(getAdminFirestore(), tag);
        const tagPosts = [...(tagData?.posts ?? [])];
        if (sortBy === "asc") {
          tagPosts.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
        }
        return { total: tagPosts.length, posts: tagPosts.slice(skip, skip + limit) };
      }

      if (useFirestoreArchiveBackend) {
        const result = await getFirestorePublicPostArchivePage(getAdminFirestore(), {
          type: type === "LONG" || type === "SHORT" ? type : undefined,
          page,
          limit,
          sortBy: sortBy === "asc" ? "asc" : "desc",
        });
        return { total: result.pagination.total, posts: result.posts };
      }

      const [total, postsRaw] = await Promise.all([
        prisma.post.count({ where }),
        prisma.post.findMany({
          where,
          orderBy: { createdAt: sortBy === "asc" ? "asc" : "desc" },
          skip,
          take: limit,
          select: includeUnpublished ? adminPostSelect : publicPostSelect,
        }),
      ]);

      return {
        total,
        posts: postsRaw.map((post) => ({
          ...post,
          tags: post.tags.map((t) => t.name),
        })),
      };
    })();

    const today = getUtcDateOnly();
    const { gte: startOfToday, lt: startOfTomorrow } = parseAnalyticsDateRange(today, today);
    const postIds = posts.map((post) => post.id);

    const distinctViewStats = await getDistinctPostViewStats(postIds, {
      gte: startOfToday,
      lt: startOfTomorrow,
    });
    const viewStats = Object.fromEntries(
      distinctViewStats.map((view) => [view.postId, { totalViews: view.totalViews, dailyViews: view.dailyViews }])
    );

    const longPostIds = posts.filter((p) => p.type === "LONG").map((p) => p.id);
    let readingStats: Record<string, { sessions: number; totalDepth: number; completed: number }> = {};

    try {
      if (longPostIds.length > 0) {
        if (isFirestoreAnalyticsEnabled()) {
          const stats = await getFirestoreReadingStatsByPost(getAdminFirestore(), longPostIds);
          readingStats = Object.fromEntries(
            [...stats].map(([postId, value]) => [
              postId,
              {
                sessions: value.sessions,
                totalDepth: value.averageDepth * value.sessions,
                completed: value.completed,
              },
            ])
          );
        } else {
          const [sessionStats, completedStats] = await Promise.all([
            prisma.readingSession.groupBy({
              by: ["postId"],
              where: { postId: { in: longPostIds } },
              _count: { _all: true },
              _avg: { maxScrollDepth: true },
            }),
            prisma.readingSession.groupBy({
              by: ["postId"],
              where: { postId: { in: longPostIds }, completed: true },
              _count: { _all: true },
            }),
          ]);

          const completedByPost = new Map(completedStats.map((row) => [row.postId, row._count._all]));
          readingStats = Object.fromEntries(
            sessionStats.map((row) => [
              row.postId,
              {
                sessions: row._count._all,
                totalDepth: (row._avg.maxScrollDepth ?? 0) * row._count._all,
                completed: completedByPost.get(row.postId) ?? 0,
              },
            ])
          );
        }
      }
    } catch (readingError) {
      console.error("Error fetching reading sessions:", readingError);
    }

    const postsWithViews = posts.map((post) => {
      const reading = readingStats[post.id];
      const avgScrollDepth = reading ? Math.round(reading.totalDepth / reading.sessions) : null;
      const completionRate = reading ? Math.round((reading.completed / reading.sessions) * 100) : null;

      return {
        ...post,
        totalViews: viewStats[post.id]?.totalViews || 0,
        dailyViews: viewStats[post.id]?.dailyViews || 0,
        readingSessions: reading?.sessions || null,
        avgScrollDepth,
        completionRate,
      };
    });

    const sortedPosts =
      sortBy === "popular" ? postsWithViews.sort((a, b) => b.totalViews - a.totalViews) : postsWithViews;
    const responsePosts = isAdmin
      ? sortedPosts
      : sortedPosts.map((post) => {
          const publicPost = { ...post };
          Reflect.deleteProperty(publicPost, "totalViews");
          Reflect.deleteProperty(publicPost, "dailyViews");
          return publicPost;
        });

    return NextResponse.json({
      posts: responsePosts,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch posts");
  }
}
