import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { invalidateDetailChanges } from "@/lib/detail-cache";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getUtcDateOnly, parseAnalyticsDateRange } from "@/lib/analytics/date-range";
import { getDistinctPostViewStats } from "@/lib/analytics/post-view-stats";
import { isPublicPostSlug } from "@/lib/public-post-policy";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreReadingStatsByPost } from "@/lib/firebase/firestore-analytics";
import { createFirestorePost, getFirestoreAdminPosts, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";

async function generateUniqueSlug(baseSlug: string): Promise<string> {
  const db = getAdminFirestore();
  let slug = baseSlug;
  let counter = 2;
  const posts = await getFirestoreAdminPosts(db);
  const reserved = new Set(posts.flatMap((post) => [post.slug, post.subSlug].filter((value): value is string => !!value)));
  while (reserved.has(slug)) {
    slug = `${baseSlug}-${counter}`;
    counter += 1;
  }
  return slug;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    if (!isAuthorizedAdmin(user)) throw ApiError.forbidden("Administrator access required");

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
      throw ApiError.validationError("Missing required fields", { required: ["title", "slug", "content"] });
    }

    const postType = type === "SHORT" ? "SHORT" : "LONG";
    const db = getAdminFirestore();
    const slug = await generateUniqueSlug(requestedSlug);
    const post = await createFirestorePost(db, {
      title,
      slug,
      excerpt: excerpt || null,
      content,
      tags: Array.isArray(tags) ? tags : [],
      type: postType,
      published: published ?? false,
      thumbnail: thumbnail || null,
      seriesId: seriesId || null,
      linkedinContent: linkedinContent || null,
      threadsContent: Array.isArray(threadsContent) ? threadsContent : [],
    });

    const changedSlugs = [slug];
    try {
      if (postType === "LONG" && createShortPost && shortPostContent) {
        const shortSlug = await generateUniqueSlug(shortPostSlug || `${slug}-short`);
        const shortExcerpt = shortPostContent
          .replace(/[#*`\[\]()>\-]/g, "")
          .replace(/\n+/g, " ")
          .trim()
          .substring(0, 200);
        const shortPost = await createFirestorePost(db, {
          title,
          slug: shortSlug,
          excerpt: shortExcerpt || null,
          content: shortPostContent,
          tags: Array.isArray(tags) ? tags : [],
          type: "SHORT",
          published: true,
          thumbnail: thumbnail || null,
          seriesId: seriesId || null,
          linkedinContent: linkedinContent || null,
          threadsContent: Array.isArray(threadsContent) ? threadsContent : [],
        });
        changedSlugs.push(shortSlug);
        await updateFirestorePost(db, post.id, { linkedShortPostId: shortPost.id });
      }
    } finally {
      invalidateDetailChanges(changedSlugs);
    }

    revalidatePath("/");
    revalidatePath("/posts");
    revalidatePath("/short-posts");
    revalidatePath("/tags");
    revalidatePath("/sitemap.xml");
    revalidatePath("/feed.xml");
    revalidatePostListCaches();
    return NextResponse.json(
      Object.fromEntries(Object.entries(post).filter(([key]) => key !== "tags" && key !== "series" && key !== "tagIds")),
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes("already in use")) {
      return ApiError.duplicateEntry("post URL", { field: "url" }).toResponse();
    }
    return handleApiError(error, "Failed to create post");
  }
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const page = Math.max(1, Number.parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.max(1, Number.parseInt(searchParams.get("limit") || "20", 10));
    const tag = searchParams.get("tag");
    const includeUnpublishedRequested = searchParams.get("includeUnpublished") === "true";
    const sortBy = searchParams.get("sortBy") || "desc";
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const type = searchParams.get("type");
    const search = searchParams.get("search")?.trim() ?? "";
    const user = await getAuthUser();
    const isAdmin = Boolean(user && isAuthorizedAdmin(user));

    if (includeUnpublishedRequested && !user) throw ApiError.unauthorized();
    if (includeUnpublishedRequested && !isAdmin) throw ApiError.forbidden("Administrator access required");

    let posts = await getFirestoreAdminPosts(getAdminFirestore());
    if (!includeUnpublishedRequested) posts = posts.filter((post) => post.published && isPublicPostSlug(post.slug));
    if (tag) posts = posts.filter((post) => post.tags.some((postTag) => postTag.name === tag));
    if (type === "LONG" || type === "SHORT") posts = posts.filter((post) => post.type === type);
    if (startDate) {
      const start = new Date(startDate);
      if (!Number.isNaN(start.getTime())) posts = posts.filter((post) => post.createdAt >= start);
    }
    if (endDate) {
      const end = new Date(endDate);
      if (!Number.isNaN(end.getTime())) {
        end.setDate(end.getDate() + 1);
        posts = posts.filter((post) => post.createdAt < end);
      }
    }
    if (search) {
      const normalizedSearch = search.toLocaleLowerCase();
      const datePattern = /^\d{4}[-/]\d{2}[-/]\d{2}$/;
      const dateSearch = datePattern.test(search) ? new Date(search.replace(/\//g, "-")) : null;
      const nextDay = dateSearch ? new Date(dateSearch) : null;
      nextDay?.setDate(nextDay.getDate() + 1);
      posts = posts.filter((post) => {
        const matchesText =
          post.title.toLocaleLowerCase().includes(normalizedSearch) ||
          post.tags.some((postTag) => postTag.name.toLocaleLowerCase() === normalizedSearch) ||
          post.series?.name.toLocaleLowerCase().includes(normalizedSearch);
        const matchesDate = Boolean(dateSearch && nextDay && post.createdAt >= dateSearch && post.createdAt < nextDay);
        return matchesText || matchesDate;
      });
    }

    posts.sort((left, right) =>
      sortBy === "asc" ? left.createdAt.getTime() - right.createdAt.getTime() : right.createdAt.getTime() - left.createdAt.getTime()
    );
    const total = posts.length;
    const selectedPosts = posts.slice((page - 1) * limit, page * limit);
    const today = getUtcDateOnly();
    const { gte: startOfToday, lt: startOfTomorrow } = parseAnalyticsDateRange(today, today);
    const distinctViewStats = await getDistinctPostViewStats(
      selectedPosts.map((post) => post.id),
      { gte: startOfToday, lt: startOfTomorrow }
    );
    const viewStats = Object.fromEntries(
      distinctViewStats.map((view) => [view.postId, { totalViews: view.totalViews, dailyViews: view.dailyViews }])
    );

    const longPostIds = selectedPosts.filter((post) => post.type === "LONG").map((post) => post.id);
    const readingStats = longPostIds.length > 0 ? await getFirestoreReadingStatsByPost(getAdminFirestore(), longPostIds) : new Map();
    const postsWithViews = selectedPosts.map((post) => {
      const reading = readingStats.get(post.id);
      return {
        id: post.id,
        slug: post.slug,
        subSlug: post.subSlug,
        title: post.title,
        excerpt: post.excerpt,
        ...(includeUnpublishedRequested ? {} : { content: post.content, thumbnail: post.thumbnail, series: post.series }),
        tags: includeUnpublishedRequested ? post.tags.map(({ name }) => ({ name })) : post.tags.map(({ name }) => name),
        type: post.type,
        published: post.published,
        createdAt: post.createdAt,
        updatedAt: post.updatedAt,
        ...(includeUnpublishedRequested ? { linkedinUrl: post.linkedinUrl, threadsUrl: post.threadsUrl } : {}),
        totalViews: viewStats[post.id]?.totalViews ?? 0,
        dailyViews: viewStats[post.id]?.dailyViews ?? 0,
        readingSessions: reading?.sessions ?? null,
        avgScrollDepth: reading ? Math.round(reading.averageDepth) : null,
        completionRate: reading ? Math.round((reading.completed / reading.sessions) * 100) : null,
      };
    });
    const sortedPosts = sortBy === "popular" ? postsWithViews.sort((left, right) => right.totalViews - left.totalViews) : postsWithViews;
    const responsePosts = sortedPosts.map((post) => {
      if (isAdmin) return post;
      const publicPost = { ...post };
      Reflect.deleteProperty(publicPost, "totalViews");
      Reflect.deleteProperty(publicPost, "dailyViews");
      return publicPost;
    });

    return NextResponse.json({
      posts: responsePosts,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return handleApiError(error, "Failed to fetch posts");
  }
}
