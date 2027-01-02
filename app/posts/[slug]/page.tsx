import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { PostDetailLoader } from "@/components/post/PostDetailLoader";
import { siteConfig, siteTitle } from "@/lib/site-config";
import { getPostOpenGraphImageUrl } from "@/lib/post-open-graph-url";
import { isPostIndexable } from "@/lib/content-policy";
import { getCanonicalLongPost, getPost, getPublishedPostRedirectTarget } from "@/lib/post-data";
import { getCanonicalPostSlug } from "@/lib/public-post-policy";

// CMS mutations invalidate affected paths immediately. Keep a weekly fallback for
// maintenance outside the CMS; unchanged articles should not regenerate daily.
export const revalidate = 604800;
export const dynamicParams = true; // 빌드에 없는 slug도 ISR로 처리

const siteUrl = siteConfig.url;

export async function generateStaticParams() {
  // 빌드 시 프리렌더링 스킵 → 첫 접속 시 ISR 생성 (Neon 무료 티어 OOM 방지)
  // SHORT 포스트 및 subSlug는 런타임 redirect 로직으로 처리됨
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const canonicalSlug = getCanonicalPostSlug(decodedSlug);

  if (canonicalSlug !== decodedSlug) {
    return {
      robots: { index: false, follow: true },
      alternates: { canonical: `${siteUrl}/posts/${canonicalSlug}` },
    };
  }

  let post = await getCanonicalLongPost(decodedSlug);
  if (!post) {
    const target = await getPublishedPostRedirectTarget(decodedSlug);
    if (!target) notFound();

    if (target.type === "SHORT" || target.slug !== decodedSlug) {
      const section = target.type === "SHORT" ? "short" : "posts";
      return {
        robots: { index: false, follow: true },
        alternates: { canonical: `${siteUrl}/${section}/${target.slug}` },
      };
    }

    // Preserve the fallback for a concurrent publication/type change.
    post = await getPost(slug);
    if (!post || post.type !== "LONG" || post.slug !== decodedSlug) notFound();
  }

  const canonicalUrl = `${siteUrl}/posts/${post.slug}`;
  const ogImageUrl = getPostOpenGraphImageUrl("LONG", post);
  const description = post.excerpt || post.content.replace(/[#*`\n]/g, "").substring(0, 200) + "...";
  const isThin = !isPostIndexable("LONG", post.content);

  return {
    title: post.title,
    description,
    keywords: post.tags,
    authors: [{ name: "병스커 (Byungsker)" }],
    openGraph: {
      type: "article",
      locale: "ko_KR",
      alternateLocale: ["en_US"],
      url: canonicalUrl,
      siteName: siteConfig.siteName,
      title: siteTitle(post.title),
      description,
      publishedTime: post.createdAt.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      authors: ["병스커 (Byungsker)"],
      tags: post.tags || [],
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: post.title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: siteTitle(post.title),
      description,
      images: [ogImageUrl],
    },
    alternates: {
      canonical: canonicalUrl,
    },
    ...(isThin && { robots: { index: false, follow: true } }),
  };
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const canonicalSlug = getCanonicalPostSlug(decodedSlug);

  if (canonicalSlug !== decodedSlug) {
    permanentRedirect(`/posts/${canonicalSlug}`);
  }

  const canonicalPost = await getCanonicalLongPost(decodedSlug);
  if (canonicalPost) {
    return <PostDetailLoader slug={slug} post={canonicalPost} isFromShort={false} />;
  }

  // Only resolve lightweight redirect targets when the exact published LONG lookup misses.
  const post = await getPublishedPostRedirectTarget(decodedSlug);

  if (!post) {
    notFound();
  }

  if (post.type === "SHORT") {
    permanentRedirect(`/short/${post.slug}`);
  }
  if (post.slug !== decodedSlug) {
    permanentRedirect(`/posts/${post.slug}`);
  }

  // A concurrent publish/type change may have happened between the two queries.

  return <PostDetailLoader slug={slug} isFromShort={false} />;
}
