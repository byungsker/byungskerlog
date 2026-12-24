import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/Card";
import type { Metadata } from "next";
import { getPublicPostSlugFilter } from "@/lib/public-post-policy";
import { isPostIndexable } from "@/lib/content-policy";
import { siteTitle, siteUrl } from "@/lib/site-config";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestoreTagPageData } from "@/lib/firebase/firestore-content";

export const revalidate = 3600;
export const dynamicParams = true; // 빌드에 없는 tag도 ISR로 처리

export async function generateStaticParams() {
  // 빌드 시 프리렌더링 스킵 → 첫 접속 시 ISR 생성 (Neon 무료 티어 OOM 방지)
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }): Promise<Metadata> {
  const { tag } = await params;
  const decodedTag = decodeURIComponent(tag);
  let indexablePostCount: number;
  if (isFirestoreContentBackendEnabled()) {
    const tagData = await getFirestoreTagPageData(getAdminFirestore(), decodedTag);
    if (!tagData) notFound();
    indexablePostCount = tagData.indexablePostCount;
  } else {
    const tagData = await prisma.tag.findUnique({
      where: { name: decodedTag },
      include: {
        posts: {
          where: { published: true, slug: getPublicPostSlugFilter() },
          select: {
            content: true,
            type: true,
          },
        },
      },
    });

    if (!tagData) {
      notFound();
    }

    indexablePostCount = tagData.posts.filter((post) => isPostIndexable(post.type, post.content)).length;
  }
  const title = `${decodedTag} | 태그`;
  const socialTitle = siteTitle(title);
  const description = `"${decodedTag}" 태그가 붙은 ${indexablePostCount}개의 포스트를 확인하세요. 병스커의 기술 블로그에서 관련 글을 탐색해보세요.`;

  const shouldIndex = indexablePostCount >= 3;

  return {
    title,
    description,
    keywords: [decodedTag, "기술블로그", "개발블로그", "병스커", "Byungsker"],
    alternates: {
      canonical: `${siteUrl}/tags/${encodeURIComponent(decodedTag)}`,
    },
    robots: shouldIndex ? { index: true, follow: true } : { index: false, follow: true },
    openGraph: {
      title: socialTitle,
      description,
      url: `${siteUrl}/tags/${encodeURIComponent(decodedTag)}`,
      type: "website",
    },
    twitter: {
      card: "summary",
      title: socialTitle,
      description,
    },
  };
}

async function getPostsByTag(tagName: string) {
  try {
    if (isFirestoreContentBackendEnabled()) {
      const tagData = await getFirestoreTagPageData(getAdminFirestore(), tagName);
      return tagData?.posts ?? [];
    }

    const posts = await prisma.post.findMany({
      where: {
        published: true,
        slug: getPublicPostSlugFilter(),
        tags: {
          some: { name: tagName },
        },
      },
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        type: true,
        createdAt: true,
        tags: {
          select: { name: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return posts.map((post) => ({
      ...post,
      tags: post.tags.map((t) => t.name),
    }));
  } catch {
    return [];
  }
}

async function TagPageContent({ tag }: { tag: string }) {
  const decodedTag = decodeURIComponent(tag);
  const posts = await getPostsByTag(decodedTag);

  if (posts.length === 0) {
    notFound();
  }

  return (
    <div className="grid gap-6">
      {posts.map((post) => (
        <Link
          key={post.id}
          href={post.type === "SHORT" ? `/short/${post.slug}` : `/posts/${post.slug}`}
          prefetch={false}
          className="group"
        >
          <Card className="transition-colors hover:border-primary">
            <CardHeader>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  {post.type === "SHORT" && (
                    <span className="px-2 py-0.5 bg-secondary text-secondary-foreground rounded text-xs">Short</span>
                  )}
                  <time className="text-sm text-muted-foreground" dateTime={post.createdAt.toISOString()}>
                    {format(post.createdAt, "MMMM d, yyyy")}
                  </time>
                </div>
              </div>
              <CardTitle className="text-2xl group-hover:text-primary transition-colors">{post.title}</CardTitle>
              {post.excerpt && <CardDescription className="line-clamp-2 text-base">{post.excerpt}</CardDescription>}
            </CardHeader>
            {post.tags && post.tags.length > 0 && (
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {post.tags.map((tagName) => (
                    <span
                      key={tagName}
                      className={`px-2 py-1 rounded text-xs ${
                        tagName === decodedTag ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary"
                      }`}
                    >
                      {tagName}
                    </span>
                  ))}
                </div>
              </CardContent>
            )}
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default async function TagPage({ params }: { params: Promise<{ tag: string }> }) {
  const { tag } = await params;
  const decodedTag = decodeURIComponent(tag);

  return (
    <div className="container mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div className="max-w-5xl mx-auto">
        <div className="mb-8">
          <Link
            href="/tags"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-4"
          >
            <ArrowLeft className="w-4 h-4" />
            All Tags
          </Link>
          <h1 className="text-4xl font-bold">#{decodedTag}</h1>
        </div>
        <TagPageContent tag={tag} />
      </div>
    </div>
  );
}
