import { unstable_cache } from "next/cache";
import { PostListClient } from "./PostListClient";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublicPostArchive } from "@/lib/firebase/firestore-content";

const getPosts = unstable_cache(
  async () => {
    return getFirestorePublicPostArchive(getAdminFirestore());
  },
  ["home-posts"],
  { revalidate: 3600, tags: ["posts"] }
);

export async function PostListLoader() {
  const posts = await getPosts();
  return <PostListClient initialData={posts} />;
}
