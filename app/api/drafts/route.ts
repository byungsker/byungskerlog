import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestoreDraft, getFirestoreDrafts } from "@/lib/firebase/firestore-admin-content";

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    return NextResponse.json(await getFirestoreDrafts(getAdminFirestore(), user.id));
  } catch (error) {
    return handleApiError(error, "Failed to fetch drafts");
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();

    const body = await request.json();
    const { title, content, tags } = body;
    if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag: unknown) => typeof tag !== "string"))) {
      throw ApiError.validationError("tags must be an array of tag names");
    }
    const draft = await createFirestoreDraft(getAdminFirestore(), {
      title: title || "",
      content: content || "",
      authorId: user.id,
      tags,
    });
    return NextResponse.json(draft, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create draft");
  }
}
