import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  createFirestoreAiKnowledgePreset,
  getFirestoreAiKnowledgePresets,
} from "@/lib/firebase/firestore-admin-content";

export async function GET() {
  try {
    return NextResponse.json(await getFirestoreAiKnowledgePresets(getAdminFirestore()));
  } catch (error) {
    return handleApiError(error, "Failed to fetch presets");
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const body = await request.json();
    const { name, instruction } = body;

    if (!name || !instruction) {
      throw ApiError.validationError("name and instruction are required");
    }

    const preset = await createFirestoreAiKnowledgePreset(getAdminFirestore(), { name, instruction });
    return NextResponse.json(preset, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create preset");
  }
}
