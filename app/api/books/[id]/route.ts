import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api/errors";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { deleteFirestoreBook, updateFirestoreBook } from "@/lib/firebase/firestore-admin-content";
import { getFirestoreBookById } from "@/lib/firebase/firestore-content";
import { revalidatePath } from "next/cache";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const book = await getFirestoreBookById(getAdminFirestore(), id);

    if (!book) {
      return ApiError.notFound("Book").toResponse();
    }

    return NextResponse.json(book);
  } catch (error) {
    return handleApiError(error, "Failed to fetch book");
  }
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;

    const body = await request.json();
    const book = await updateFirestoreBook(getAdminFirestore(), id, {
      title: body.title,
      author: body.author,
      coverImage: body.coverImage,
      startedAt: body.startedAt ? new Date(body.startedAt) : null,
      finishedAt: body.finishedAt ? new Date(body.finishedAt) : null,
      summary: body.summary,
    });
    if (!book) return ApiError.notFound("Book").toResponse();
    revalidatePath("/books");
    revalidatePath("/books/[slug]", "page");

    return NextResponse.json(book);
  } catch (error) {
    return handleApiError(error, "Failed to update book");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await getAuthUser();
    if (!user) {
      throw ApiError.unauthorized();
    }

    const { id } = await params;

    const deleted = await deleteFirestoreBook(getAdminFirestore(), id);
    if (!deleted) return ApiError.notFound("Book").toResponse();
    revalidatePath("/books");
    revalidatePath("/books/[slug]", "page");

    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return handleApiError(error, "Failed to delete book");
  }
}
