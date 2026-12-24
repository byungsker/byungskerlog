import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestoreCustomSnippet, updateFirestoreCustomSnippet } from "@/lib/firebase/firestore-admin-content";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;
    const body = await request.json();
    const { name, content, shortcut, order } = body;

    const snippet = await updateFirestoreCustomSnippet(getAdminFirestore(), id, {
      ...(name !== undefined && { name }),
      ...(content !== undefined && { content }),
      ...(shortcut !== undefined && { shortcut }),
      ...(order !== undefined && { order }),
    });
    if (!snippet) throw ApiError.notFound("Snippet");
    return NextResponse.json(snippet);
  } catch (error) {
    return handleApiError(error, "Failed to update snippet");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;

    const deleted = await deleteFirestoreCustomSnippet(getAdminFirestore(), id);
    if (!deleted) throw ApiError.notFound("Snippet");

    return NextResponse.json({ message: "Snippet deleted successfully" });
  } catch (error) {
    return handleApiError(error, "Failed to delete snippet");
  }
}
