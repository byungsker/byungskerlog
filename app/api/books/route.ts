import { NextResponse } from "next/server";
import { handleApiError } from "@/lib/api/errors";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestoreBook } from "@/lib/firebase/firestore-admin-content";
import { getFirestoreBookList } from "@/lib/firebase/firestore-content";
import { revalidatePath } from "next/cache";

export async function GET() {
  try {
    return NextResponse.json(await getFirestoreBookList(getAdminFirestore()));
  } catch (error) {
    return handleApiError(error, "Failed to fetch books");
  }
}

export async function POST(request: Request) {
  try {
    const user = await getAuthUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    if (!body.title) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const book = await createFirestoreBook(getAdminFirestore(), {
      title: body.title,
      author: body.author || "",
      coverImage: body.coverImage || null,
      startedAt: body.startedAt ? new Date(body.startedAt) : null,
      finishedAt: body.finishedAt ? new Date(body.finishedAt) : null,
      summary: body.summary || null,
    });
    revalidatePath("/books");
    revalidatePath("/books/[slug]", "page");
    return NextResponse.json(book, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create book");
  }
}
