import { siteUrl } from "@/lib/site-config";

export const DEFAULT_POST_OG_PATH = "/img-og-logo.png";
export const POST_OG_SIZE = { width: 1200, height: 630 } as const;

export function getPostOpenGraphImageUrl(
  type: "LONG" | "SHORT",
  post: { slug: string; thumbnail: string | null }
) {
  const section = type === "LONG" ? "posts" : "short";
  const path = post.thumbnail
    ? `/${section}/${encodeURIComponent(post.slug)}/opengraph-image`
    : DEFAULT_POST_OG_PATH;
  return `${siteUrl}${path}`;
}
