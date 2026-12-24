import { NextRequest, NextResponse } from "next/server";
import { readDetailCacheSnapshot, invalidateDetailChanges } from "@/lib/detail-cache";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { syncFirestoreSeriesFromPrisma } from "@/lib/firebase/firestore-content-sync";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;
    const body = await request.json();
    const { name, description } = body;

    const before = await readDetailCacheSnapshot();
    const series = await prisma.series.update({
      where: { id },
      data: {
        ...(name && { name }),
        ...(description !== undefined && { description }),
      },
    });
    await invalidateDetailChanges(before, [], [id]);
    await syncFirestoreSeriesFromPrisma(series.id);
    return NextResponse.json(series);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return ApiError.notFound("Series").toResponse();
    }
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

    const before = await readDetailCacheSnapshot();
    await prisma.series.delete({
      where: { id },
    });
    await invalidateDetailChanges(before, [], [id]);
    await syncFirestoreSeriesFromPrisma(id);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2025") {
      return ApiError.notFound("Series").toResponse();
    }
    return handleApiError(error, "Failed to delete series");
  }
}
