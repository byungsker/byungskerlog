import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestoreDraft, getFirestoreDraft, updateFirestoreDraft } from "@/lib/firebase/firestore-admin-content";

type DraftRouteContext = { params: Promise<{ id: string }> };

async function getOwnedDraft(id: string, userId: string) {
  const draft = await getFirestoreDraft(getAdminFirestore(), id);
  if (!draft) throw ApiError.notFound("Draft");
  if (draft.authorId !== userId) throw ApiError.forbidden();
  return draft;
}

export async function GET(_request: Request, { params }: DraftRouteContext) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    return NextResponse.json(await getOwnedDraft((await params).id, user.id));
  } catch (error) {
    return handleApiError(error, "Failed to fetch draft");
  }
}

export async function PATCH(request: Request, { params }: DraftRouteContext) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    const { id } = await params;
    await getOwnedDraft(id, user.id);
    const body = await request.json();
    const { title, content, tags } = body;
    if (tags !== undefined && (!Array.isArray(tags) || tags.some((tag: unknown) => typeof tag !== "string"))) {
      throw ApiError.validationError("tags must be an array of tag names");
    }
    const draft = await updateFirestoreDraft(getAdminFirestore(), id, {
      ...(title !== undefined && { title }),
      ...(content !== undefined && { content }),
      ...(tags !== undefined && { tags }),
    });
    if (!draft) throw ApiError.notFound("Draft");
    return NextResponse.json(draft);
  } catch (error) {
    return handleApiError(error, "Failed to update draft");
  }
}

export async function DELETE(_request: Request, { params }: DraftRouteContext) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    const { id } = await params;
    await getOwnedDraft(id, user.id);
    if (!(await deleteFirestoreDraft(getAdminFirestore(), id))) throw ApiError.notFound("Draft");
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Failed to delete draft");
  }
}
