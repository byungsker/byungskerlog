import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api/errors";
import { getAuthUser } from "@/lib/auth";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { createFirestoreBook } from "@/lib/firebase/firestore-admin-content";
import { getFirestoreBookList } from "@/lib/firebase/firestore-content";
import { revalidatePath } from "next/cache";
import { syncFirestoreBookFromPrisma } from "@/lib/firebase/firestore-content-sync";

export async function GET() {
  try {
    if (isFirestoreContentBackendEnabled()) {
      return NextResponse.json(await getFirestoreBookList(getAdminFirestore()));
    }

    const books = await prisma.book.findMany({
      include: {
        _count: {
          select: { posts: true },
        },
      },
      orderBy: { finishedAt: "desc" },
    });

    return NextResponse.json(books);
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

    if (isFirestoreContentBackendEnabled()) {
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
    }

    const baseSlug = body.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    let slug = baseSlug;
    let counter = 1;

    while (await prisma.book.findUnique({ where: { slug } })) {
      counter++;
      slug = `${baseSlug}-${counter}`;
    }

    const book = await prisma.book.create({
      data: {
        title: body.title,
        author: body.author || "",
        slug,
        coverImage: body.coverImage || null,
        startedAt: body.startedAt ? new Date(body.startedAt) : null,
        finishedAt: body.finishedAt ? new Date(body.finishedAt) : null,
        summary: body.summary || null,
      },
    });
    await syncFirestoreBookFromPrisma(book.id);

    return NextResponse.json(book, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to create book");
  }
}
