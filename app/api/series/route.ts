import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestoreSeries } from "@/lib/firebase/firestore-admin-content";
import { getFirestoreSeriesList } from "@/lib/firebase/firestore-content";

function generateSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .trim();
}

export async function GET() {
  try {
    return NextResponse.json(await getFirestoreSeriesList(getAdminFirestore()));
  } catch (error) {
    return handleApiError(error, "Failed to fetch series");
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const body = await request.json();
    const { name, description } = body;

    if (!name) {
      throw ApiError.validationError("Series name is required");
    }

    const slug = generateSlug(name);

    const series = await createFirestoreSeries(getAdminFirestore(), { name, slug, description: description || null });
    if (!series) return ApiError.duplicateEntry("series with this name").toResponse();
    revalidatePath("/series");
    revalidatePath("/series/[slug]", "page");
    return NextResponse.json(series, { status: 201 });
  } catch (error) {
    if (error instanceof Error && error.message.includes("already reserved")) return ApiError.duplicateEntry("series with this name").toResponse();
    return handleApiError(error, "Failed to create series");
  }
}
