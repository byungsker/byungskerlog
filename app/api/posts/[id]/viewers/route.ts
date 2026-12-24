import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePostViewerPage } from "@/lib/firebase/firestore-analytics";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export const dynamic = "force-dynamic";

function parsePositiveInteger(value: string | null, fallback: number, maximum?: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return maximum ? Math.min(parsed, maximum) : parsed;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) throw ApiError.unauthorized();
    if (!isAuthorizedAdmin(user)) throw ApiError.forbidden("Administrator access required");

    const { id } = await params;
    const searchParams = request.nextUrl.searchParams;
    const page = parsePositiveInteger(searchParams.get("page"), 1);
    const limit = parsePositiveInteger(searchParams.get("limit"), DEFAULT_LIMIT, MAX_LIMIT);
    const result = await getFirestorePostViewerPage(getAdminFirestore(), id, { page, limit });
    if (!result) throw ApiError.notFound("Post");
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error, "Failed to fetch post viewer records");
  }
}
