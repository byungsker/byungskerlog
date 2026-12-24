import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import {
  createFirestoreAiKnowledgeReference,
  getFirestoreAiKnowledgeReferencesForPreset,
} from "@/lib/firebase/firestore-admin-content";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    if (isFirestoreContentBackendEnabled()) {
      return NextResponse.json(await getFirestoreAiKnowledgeReferencesForPreset(getAdminFirestore(), id));
    }

    const references = await prisma.aIKnowledgeReference.findMany({
      where: { presetId: id },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(references);
  } catch (error) {
    return handleApiError(error, "Failed to fetch references");
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;
    const body = await request.json();
    const { title, content } = body;

    if (!title || !content) {
      throw ApiError.validationError("title and content are required");
    }

    if (isFirestoreContentBackendEnabled()) {
      const reference = await createFirestoreAiKnowledgeReference(getAdminFirestore(), id, { title, content });
      if (!reference) throw ApiError.notFound("Preset");
      return NextResponse.json(reference, { status: 201 });
    }

    const preset = await prisma.aIKnowledgePreset.findUnique({
      where: { id },
    });

    if (!preset) {
      throw ApiError.notFound("Preset");
    }

    const reference = await prisma.aIKnowledgeReference.create({
      data: {
        title,
        content,
        presetId: id,
      },
    });

    return NextResponse.json(reference, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create reference");
  }
}
