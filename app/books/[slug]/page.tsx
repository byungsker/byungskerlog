import { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/auth";
import { BookDetailPageClient } from "./BookDetailPageClient";
import { siteConfig, siteTitle, siteUrl } from "@/lib/site-config";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreBookBySlug } from "@/lib/firebase/firestore-content";

interface BookDetailPageProps {
  params: Promise<{ slug: string }>;
}

async function getBook(slug: string) {
  if (isFirestoreContentBackendEnabled()) return getFirestoreBookBySlug(getAdminFirestore(), slug);

  return await prisma.book.findUnique({
    where: { slug },
    include: {
      posts: {
        select: {
          id: true,
          title: true,
          slug: true,
          excerpt: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });
}

export async function generateMetadata({ params }: BookDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const book = await getBook(slug);

  if (!book) {
    notFound();
  }

  const canonicalUrl = `${siteUrl}/books/${book.slug}`;

  return {
    title: book.title,
    description: book.summary || `${book.author}의 ${book.title}`,
    robots: { index: false, follow: true },
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: siteTitle(book.title),
      description: book.summary || `${book.author}의 ${book.title}`,
      url: canonicalUrl,
      type: "article",
      siteName: siteConfig.siteName,
    },
    twitter: {
      card: "summary",
      title: siteTitle(book.title),
      description: book.summary || `${book.author}의 ${book.title}`,
    },
  };
}

export default async function BookDetailPage({ params }: BookDetailPageProps) {
  const { slug } = await params;
  const book = await getBook(slug);

  if (!book) {
    notFound();
  }

  const user = await getAuthUser();
  const isAdmin = user != null;

  return <BookDetailPageClient book={book} isAdmin={isAdmin} />;
}
