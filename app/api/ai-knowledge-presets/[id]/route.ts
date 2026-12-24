import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  deleteFirestoreAiKnowledgePreset,
  getFirestoreAiKnowledgePreset,
  updateFirestoreAiKnowledgePreset,
} from "@/lib/firebase/firestore-admin-content";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const preset = await getFirestoreAiKnowledgePreset(getAdminFirestore(), id);
    if (!preset) {
      throw ApiError.notFound("Preset");
    }

    return NextResponse.json(preset);
  } catch (error) {
    return handleApiError(error, "Failed to fetch preset");
  }
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;
    const body = await request.json();
    const { name, instruction, lastUsedAt } = body;

    const preset = await updateFirestoreAiKnowledgePreset(getAdminFirestore(), id, {
      ...(name !== undefined && { name }),
      ...(instruction !== undefined && { instruction }),
      ...(lastUsedAt !== undefined && { lastUsedAt: new Date(lastUsedAt) }),
    });
    if (!preset) throw ApiError.notFound("Preset");
    return NextResponse.json(preset);
  } catch (error) {
    return handleApiError(error, "Failed to update preset");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;

    const deleted = await deleteFirestoreAiKnowledgePreset(getAdminFirestore(), id);
    if (!deleted) throw ApiError.notFound("Preset");

    return NextResponse.json({ message: "Preset deleted successfully" });
  } catch (error) {
    return handleApiError(error, "Failed to delete preset");
  }
}
