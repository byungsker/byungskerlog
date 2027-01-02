import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import { PostDetailLoader } from "@/components/post/PostDetailLoader";
import { getPost, getPublishedPostRedirectTarget } from "@/lib/post-data";
import { siteConfig, siteTitle } from "@/lib/site-config";
import { getPostOpenGraphImageUrl } from "@/lib/post-open-graph-url";
import { isPostIndexable } from "@/lib/content-policy";

// CMS mutations invalidate affected paths immediately. Keep a weekly fallback for
// maintenance outside the CMS; unchanged articles should not regenerate daily.
export const revalidate = 604800;
export const dynamicParams = true; // 빌드에 없는 slug도 ISR로 처리

const siteUrl = siteConfig.url;

export async function generateStaticParams() {
  // 빌드 시 프리렌더링 스킵 → 첫 접속 시 ISR 생성 (Neon 무료 티어 OOM 방지)
  // subSlug 접근은 런타임 redirect 로직으로 처리됨
  return [];
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const target = await getPublishedPostRedirectTarget(decodedSlug);
  if (target && target.slug !== decodedSlug) {
    return {
      robots: { index: false, follow: true },
      alternates: { canonical: `${siteUrl}/short/${target.slug}` },
    };
  }

  const post = await getPost(slug);
  if (!post || post.type !== "SHORT") notFound();
  const isThin = !isPostIndexable("SHORT", post.content);

  const canonicalUrl = `${siteUrl}/short/${post.slug}`;
  const ogImageUrl = getPostOpenGraphImageUrl("SHORT", post);
  const description = post.excerpt || post.content.replace(/[#*`\n]/g, "").substring(0, 200) + "...";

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

export default async function ShortPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);

  const baseMatch = await getPublishedPostRedirectTarget(decodedSlug);

  if (baseMatch && baseMatch.slug !== decodedSlug) {
    permanentRedirect(`/short/${baseMatch.slug}`);
  }

  const post = await getPost(slug);

  if (!post) {
    notFound();
  }

  if (post.type !== "SHORT") {
    notFound();
  }

  return <PostDetailLoader slug={slug} post={post} isFromShort={true} />;
}
