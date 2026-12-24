import { Metadata } from "next";
import { BooksPageClient } from "./BooksPageClient";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreBookList } from "@/lib/firebase/firestore-content";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "읽은 책",
  description: "내가 읽은 책들과 관련 글 모음",
};

async function getBooks() {
  return getFirestoreBookList(getAdminFirestore());
}

export default async function BooksPage() {
  const books = await getBooks();

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="max-w-7xl mx-auto">
        <BooksPageClient books={books} />
      </div>
    </div>
  );
}
