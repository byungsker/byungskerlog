import { calculateReadingTime } from "@/lib/reading-time";
import type { HomePost, Post } from "@/lib/types/post";

export function toHomePost(post: Post): HomePost {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    thumbnail: post.thumbnail,
    tags: post.tags,
    type: post.type,
    createdAt: post.createdAt,
    series: post.series,
    readingTime: calculateReadingTime(post.content),
  };
}
