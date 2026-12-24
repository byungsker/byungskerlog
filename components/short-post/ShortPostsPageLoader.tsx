import { getPostListCacheKey } from "@/lib/post-cache";
import { unstable_cache } from "next/cache";
import { ShortPostsPageClient } from "./ShortPostsPageClient";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicPostArchivePage } from "@/lib/firebase/firestore-content";

interface ShortPostsPageLoaderProps {
  page: number;
  countOnly?: boolean;
}

const getShortPosts = (page: number) =>
  unstable_cache(
    async () => {
      const limit = 20;

      try {
        return await getFirestorePublicPostArchivePage(getAdminFirestore(), { type: "SHORT", page, limit });
      } catch (error) {
        console.error("[ShortPostsPageLoader] Failed to load short posts", error);
        throw error;
      }
    },
    [getPostListCacheKey("short", page)],
    { revalidate: 3600, tags: ["posts", "short-posts"] }
  )();

export async function ShortPostsPageLoader({ page, countOnly }: ShortPostsPageLoaderProps) {
  const data = await getShortPosts(page);

  if (countOnly) {
    return (
      <span aria-label={`총 Shorts ${data.pagination.total}개`} className="text-xl text-muted-foreground">
        {data.pagination.total}
      </span>
    );
  }

  return <ShortPostsPageClient initialData={data} currentPage={page} />;
}
