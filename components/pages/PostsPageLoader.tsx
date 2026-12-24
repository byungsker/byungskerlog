import { unstable_cache } from "next/cache";
import { getPostListCacheKey } from "@/lib/post-cache";
import { PostsPageClient } from "./PostsPageClient";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicPostArchivePage } from "@/lib/firebase/firestore-content";

interface PostsPageLoaderProps {
  page: number;
  countOnly?: boolean;
}

const getPosts = (page: number) =>
  unstable_cache(
    async () => {
      const limit = 20;

      try {
        return await getFirestorePublicPostArchivePage(getAdminFirestore(), { type: "LONG", page, limit });
      } catch (error) {
        console.error("[PostsPageLoader] Failed to load posts", error);
        throw error;
      }
    },
    [getPostListCacheKey("long", page)],
    { revalidate: 3600, tags: ["posts"] }
  )();

export async function PostsPageLoader({ page, countOnly }: PostsPageLoaderProps) {
  const data = await getPosts(page);

  if (countOnly) {
    return (
      <span aria-label={`총 포스트 ${data.pagination.total}개`} className="text-xl text-muted-foreground">
        {data.pagination.total}
      </span>
    );
  }

  return <PostsPageClient initialData={data} currentPage={page} />;
}
