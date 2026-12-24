import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { invalidateDetailChanges } from "@/lib/detail-cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestorePostAnalytics } from "@/lib/firebase/firestore-analytics";
import { deleteFirestorePost, getFirestoreAdminPost, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";

function revalidatePostPages() {
  revalidatePath("/");
  revalidatePath("/posts");
  revalidatePath("/short-posts");
  revalidatePath("/tags");
  revalidatePath("/sitemap.xml");
  revalidatePath("/feed.xml");
  revalidatePostListCaches();
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    if (!isAuthorizedAdmin(user)) throw ApiError.forbidden("Administrator access required");

    const { id } = await params;
    const post = await deleteFirestorePost(getAdminFirestore(), id);
    if (!post) throw ApiError.notFound("Post");

    try {
      await deleteFirestorePostAnalytics(getAdminFirestore(), id);
    } catch (analyticsCleanupError) {
      console.error("Failed to clean Firestore analytics after post deletion:", analyticsCleanupError);
    }

    revalidatePostPages();
    invalidateDetailChanges([post.slug, post.subSlug]);
    return NextResponse.json({ message: "Post deleted successfully" }, { status: 200 });
  } catch (error) {
    return handleApiError(error, "Failed to delete post");
  }
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const post = await getFirestoreAdminPost(getAdminFirestore(), id);
    if (!post) throw ApiError.notFound("Post");
    if (!post.published) {
      const user = await getAuthUser();
      if (!user || !isAuthorizedAdmin(user)) throw ApiError.notFound("Post");
    }
    return NextResponse.json(post);
  } catch (error) {
    return handleApiError(error, "Failed to fetch post");
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    if (!isAuthorizedAdmin(user)) throw ApiError.forbidden("Administrator access required");

    const { id } = await params;
    const body = await request.json();
    const updates: Record<string, unknown> = {};
    for (const key of [
      "title",
      "slug",
      "subSlug",
      "excerpt",
      "content",
      "published",
      "thumbnail",
      "seriesId",
      "type",
      "linkedinUrl",
      "threadsUrl",
      "linkedinContent",
      "threadsContent",
      "linkedShortPostId",
      "bookId",
    ]) {
      if (key in body) updates[key] = body[key];
    }
    if ("tags" in body) {
      if (!Array.isArray(body.tags) || body.tags.some((tag: unknown) => typeof tag !== "string")) {
        throw ApiError.validationError("tags must be an array of tag names");
      }
      updates.tags = body.tags;
    }
    if (updates.type !== undefined && updates.type !== "LONG" && updates.type !== "SHORT") {
      throw ApiError.validationError("type must be LONG or SHORT");
    }
    if (typeof updates.slug === "string") updates.slug = updates.slug.trim();
    if (typeof updates.subSlug === "string") updates.subSlug = updates.subSlug.trim();

    const existing = await getFirestoreAdminPost(getAdminFirestore(), id);
    if (!existing) throw ApiError.notFound("Post");
    const post = await updateFirestorePost(getAdminFirestore(), id, updates as Parameters<typeof updateFirestorePost>[2]);
    if (!post) throw ApiError.notFound("Post");

    revalidatePostPages();
    invalidateDetailChanges([existing.slug, existing.subSlug, post.slug, post.subSlug]);
    return NextResponse.json(post);
  } catch (error) {
    if (error instanceof Error && error.message.includes("already in use")) {
      return ApiError.duplicateEntry("post URL", { field: "url" }).toResponse();
    }
    return handleApiError(error, "Failed to update post");
  }
}
