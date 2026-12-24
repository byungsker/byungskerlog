import { revalidatePath } from "next/cache";

/**
 * Detail routes are cached by slug and can depend on related posts, tags, and series.
 * Revalidating both dynamic route patterns keeps those dependency changes correct
 * without reading the full content collection before and after every write.
 */
export function invalidatePostPaths(slugs: Iterable<string | null | undefined>) {
  for (const slug of new Set(slugs)) {
    if (!slug) continue;
    revalidatePath(`/posts/${slug}`);
    revalidatePath(`/short/${slug}`);
  }
}

export function invalidateDetailChanges(explicitSlugs: Iterable<string | null | undefined> = []) {
  invalidatePostPaths(explicitSlugs);
  revalidatePath("/posts/[slug]", "page");
  revalidatePath("/short/[slug]", "page");
}
