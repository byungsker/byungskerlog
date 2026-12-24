import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  deleteFirestoreAiKnowledgeReference,
  updateFirestoreAiKnowledgeReference,
} from "@/lib/firebase/firestore-admin-content";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; refId: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id, refId } = await params;
    const body = await request.json();
    const { title, content } = body;

    const reference = await updateFirestoreAiKnowledgeReference(getAdminFirestore(), id, refId, {
      ...(title !== undefined && { title }),
      ...(content !== undefined && { content }),
    });
    if (!reference) throw ApiError.notFound("Reference");
    return NextResponse.json(reference);
  } catch (error) {
    return handleApiError(error, "Failed to update reference");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string; refId: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id, refId } = await params;

    const deleted = await deleteFirestoreAiKnowledgeReference(getAdminFirestore(), id, refId);
    if (!deleted) throw ApiError.notFound("Reference");

    return NextResponse.json({ message: "Reference deleted successfully" });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return ApiError.notFound("Reference").toResponse();
    }
    return handleApiError(error, "Failed to delete reference");
  }
}
