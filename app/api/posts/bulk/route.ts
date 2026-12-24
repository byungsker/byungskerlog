import { NextRequest, NextResponse } from "next/server";
import { readDetailCacheSnapshot, invalidateDetailChanges } from "@/lib/detail-cache";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { syncFirestorePostsFromPrisma } from "@/lib/firebase/firestore-content-sync";
import { deleteFirestorePostAnalytics } from "@/lib/firebase/firestore-analytics";
import { getAdminFirestore, isFirestoreAnalyticsEnabled } from "@/lib/firebase/admin";

type BulkAction = "delete" | "publish" | "unpublish";

interface BulkActionRequest {
  action: BulkAction;
  postIds: string[];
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

    const body = (await request.json()) as BulkActionRequest;
    const { action, postIds } = body;

    if (!action || !postIds || !Array.isArray(postIds) || postIds.length === 0) {
      throw ApiError.validationError("action and postIds are required");
    }

    if (!["delete", "publish", "unpublish"].includes(action)) {
      throw ApiError.validationError("Invalid action. Must be 'delete', 'publish', or 'unpublish'");
    }

    const before = await readDetailCacheSnapshot();
    const linkedPostIds =
      action === "delete"
        ? (
            await prisma.post.findMany({
              where: { linkedShortPostId: { in: postIds } },
              select: { id: true },
            })
          ).map((post) => post.id)
        : [];
    let result: { count: number };

    switch (action) {
      case "delete":
        result = await prisma.post.deleteMany({
          where: { id: { in: postIds } },
        });
        break;

      case "publish":
        result = await prisma.post.updateMany({
          where: { id: { in: postIds } },
          data: { published: true },
        });
        break;

      case "unpublish":
        result = await prisma.post.updateMany({
          where: { id: { in: postIds } },
          data: { published: false },
        });
        break;

      default:
        throw ApiError.validationError("Invalid action");
    }

    if (action === "delete" && isFirestoreAnalyticsEnabled()) {
      const db = getAdminFirestore();
      for (const postId of postIds) {
        try {
          await deleteFirestorePostAnalytics(db, postId);
        } catch (analyticsCleanupError) {
          console.error("Failed to clean Firestore analytics after bulk post deletion:", analyticsCleanupError);
        }
      }
    }

    await invalidateDetailChanges(before, postIds);
    revalidatePath("/");
    revalidatePath("/posts");
    revalidatePath("/short-posts");
    revalidatePath("/tags");
    revalidatePath("/admin/posts");
    revalidatePath("/sitemap.xml");
    revalidatePath("/feed.xml");
    revalidatePostListCaches();
    await syncFirestorePostsFromPrisma([...postIds, ...linkedPostIds]);

    const actionMessages: Record<BulkAction, string> = {
      delete: "deleted",
      publish: "published",
      unpublish: "unpublished",
    };

    return NextResponse.json({
      message: `${result.count} post(s) ${actionMessages[action]} successfully`,
      count: result.count,
    });
  } catch (error) {
    return handleApiError(error, "Failed to perform bulk action");
  }
}
