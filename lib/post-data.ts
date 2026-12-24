import { cache } from "react";
import { getAdminFirestore } from "@/lib/firebase/admin";
import {
  getFirestorePostBySlug,
  getFirestorePrevNextPosts,
  getFirestorePublishedPostRedirectTarget,
  getFirestoreRelatedPosts,
  getFirestoreSeriesPosts,
  getFirestoreShortPostsNav,
  type PostDetailWithRelations,
} from "@/lib/firebase/firestore-content";

function toPostData(post: PostDetailWithRelations) {
  return { ...post, tags: post.tags.map((tag) => tag.name) };
}

export const getPost = cache(async (slug: string) => {
  const decodedSlug = decodeURIComponent(slug);
  const post = await getFirestorePostBySlug(getAdminFirestore(), decodedSlug, { includeSubSlug: true });
  return post ? toPostData(post) : null;
});

export const getCanonicalLongPost = cache(async (decodedSlug: string) => {
  const post = await getFirestorePostBySlug(getAdminFirestore(), decodedSlug, { type: "LONG" });
  return post ? toPostData(post) : null;
});

export const getPublishedPostRedirectTarget = cache(async (decodedSlug: string) =>
  getFirestorePublishedPostRedirectTarget(getAdminFirestore(), decodedSlug)
);

export async function getSeriesPosts(seriesId: string | null) {
  return getFirestoreSeriesPosts(getAdminFirestore(), seriesId);
}

export async function getPrevNextPosts(
  createdAt: Date,
  seriesId: string | null,
  currentSlug: string,
  filterByShortType: boolean
) {
  return getFirestorePrevNextPosts(getAdminFirestore(), createdAt, seriesId, currentSlug, filterByShortType);
}

export async function getRelatedPosts(tags: string[], currentSlug: string, filterByShortType: boolean) {
  return getFirestoreRelatedPosts(getAdminFirestore(), tags, currentSlug, filterByShortType);
}

export async function getShortPostsNav(createdAt: Date, currentSlug: string, postType: string) {
  return getFirestoreShortPostsNav(getAdminFirestore(), createdAt, currentSlug, postType);
}

export type Post = NonNullable<Awaited<ReturnType<typeof getPost>>>;
export type SeriesPost = Awaited<ReturnType<typeof getSeriesPosts>>[number];
export type RelatedPost = Awaited<ReturnType<typeof getRelatedPosts>>[number];
export type PrevNextPost = { slug: string; title: string } | null;
