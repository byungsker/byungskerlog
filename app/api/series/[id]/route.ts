import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestoreSeries, updateFirestoreSeries } from "@/lib/firebase/firestore-admin-content";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;
    const body = await request.json();
    const { name, description } = body;

    const series = await updateFirestoreSeries(getAdminFirestore(), id, {
      ...(name && { name }),
      ...(description !== undefined && { description }),
    });
    if (!series) return ApiError.notFound("Series").toResponse();
    revalidatePath("/series");
    revalidatePath("/series/[slug]", "page");
    revalidatePath("/posts/[slug]", "page");
    revalidatePath("/short/[slug]", "page");
    return NextResponse.json(series);
  } catch (error) {
    return handleApiError(error, "Failed to update series");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;

    const deleted = await deleteFirestoreSeries(getAdminFirestore(), id);
    if (!deleted) return ApiError.notFound("Series").toResponse();
    revalidatePath("/series");
    revalidatePath("/series/[slug]", "page");
    revalidatePath("/posts/[slug]", "page");
    revalidatePath("/short/[slug]", "page");
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error, "Failed to delete series");
  }
}
