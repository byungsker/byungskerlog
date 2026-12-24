import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { revalidatePostListCaches } from "@/lib/post-cache";
import { invalidateDetailChanges } from "@/lib/detail-cache";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreAdminPost, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";

const SUB_SLUG_REGEX = /^[a-z0-9-]+$/;

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!isAuthorizedAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

    const { id } = await params;
    const body = await request.json();
    const { subSlug } = body;
    if (!subSlug || typeof subSlug !== "string") {
      return NextResponse.json({ error: "subSlug is required" }, { status: 400 });
    }

    const trimmedSubSlug = subSlug.trim().toLowerCase();
    if (!SUB_SLUG_REGEX.test(trimmedSubSlug) || trimmedSubSlug.startsWith("-") || trimmedSubSlug.endsWith("-")) {
      return NextResponse.json({ error: "영문 소문자, 숫자, 하이픈(-)만 사용할 수 있습니다." }, { status: 400 });
    }
    if (trimmedSubSlug.includes("--")) {
      return NextResponse.json({ error: "연속된 하이픈은 사용할 수 없습니다." }, { status: 400 });
    }

    const db = getAdminFirestore();
    const existingPost = await getFirestoreAdminPost(db, id);
    if (!existingPost) return NextResponse.json({ error: "Post not found" }, { status: 404 });

    const updatedPost = await updateFirestorePost(db, id, { subSlug: trimmedSubSlug });
    if (!updatedPost) return NextResponse.json({ error: "Post not found" }, { status: 404 });
    revalidatePath("/");
    revalidatePath("/posts");
    revalidatePostListCaches();
    invalidateDetailChanges([existingPost.slug, existingPost.subSlug, trimmedSubSlug]);
    revalidatePath("/sitemap.xml");
    revalidatePath("/feed.xml");

    return NextResponse.json({ subSlug: updatedPost.subSlug, message: "Sub slug updated successfully" });
  } catch (error) {
    console.error("Error updating sub slug:", error);
    if (error instanceof Error && error.message.includes("already in use")) {
      return NextResponse.json({ error: "이미 사용 중인 URL입니다." }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to update sub slug" }, { status: 500 });
  }
}
