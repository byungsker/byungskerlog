import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { invalidateDetailChanges } from "@/lib/detail-cache";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { deleteFirestorePostAnalytics } from "@/lib/firebase/firestore-analytics";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestorePosts, updateFirestorePostPublishState } from "@/lib/firebase/firestore-admin-posts";

type BulkAction = "delete" | "publish" | "unpublish";

interface BulkActionRequest {
  action: BulkAction;
  postIds: string[];
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    if (!isAuthorizedAdmin(user)) throw ApiError.forbidden("Administrator access required");

    const body = (await request.json()) as BulkActionRequest;
    const { action, postIds } = body;
    if (!action || !Array.isArray(postIds) || postIds.length === 0) {
      throw ApiError.validationError("action and postIds are required");
    }
    if (!["delete", "publish", "unpublish"].includes(action)) {
      throw ApiError.validationError("Invalid action. Must be 'delete', 'publish', or 'unpublish'");
    }

    const db = getAdminFirestore();
    let affectedIds: string[];
    if (action === "delete") {
      affectedIds = await deleteFirestorePosts(db, postIds);
      for (const postId of affectedIds) {
        try {
          await deleteFirestorePostAnalytics(db, postId);
        } catch (analyticsCleanupError) {
          console.error("Failed to clean Firestore analytics after bulk post deletion:", analyticsCleanupError);
        }
      }
    } else {
      affectedIds = await updateFirestorePostPublishState(db, postIds, action === "publish");
    }

    invalidateDetailChanges();
    revalidatePath("/");
    revalidatePath("/posts");
    revalidatePath("/short-posts");
    revalidatePath("/tags");
    revalidatePath("/admin/posts");
    revalidatePath("/sitemap.xml");
    revalidatePath("/feed.xml");
    revalidatePostListCaches();

    const messages: Record<BulkAction, string> = { delete: "deleted", publish: "published", unpublish: "unpublished" };
    return NextResponse.json({ message: `${affectedIds.length} post(s) ${messages[action]} successfully`, count: affectedIds.length });
  } catch (error) {
    return handleApiError(error, "Failed to perform bulk action");
  }
}
