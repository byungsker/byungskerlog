import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestoreCustomSnippet, getFirestoreCustomSnippets } from "@/lib/firebase/firestore-admin-content";

export async function GET() {
  try {
    return NextResponse.json(await getFirestoreCustomSnippets(getAdminFirestore()));
  } catch (error) {
    return handleApiError(error, "Failed to fetch snippets");
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const body = await request.json();
    const { name, content, shortcut, order } = body;

    if (!name || !content) {
      throw ApiError.validationError("name and content are required");
    }

    const snippet = await createFirestoreCustomSnippet(getAdminFirestore(), { name, content, shortcut, order });
    return NextResponse.json(snippet, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create snippet");
  }
}
