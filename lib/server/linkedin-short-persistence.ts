import type { NormalizedLinkedInShortImportRecord } from "@/lib/linkedin-short-import";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { createFirestorePost, getFirestoreAdminPosts, updateFirestorePost } from "@/lib/firebase/firestore-admin-posts";
import { generateSlug } from "@/lib/utils/slug";

export interface LinkedInShortImportSummary {
  imported: number;
  skipped: number;
  created: number;
  updated: number;
}

function isUrlConflict(error: unknown): boolean {
  return error instanceof Error && error.message.includes("already in use");
}

function generateAvailableSlug(title: string, sourceUrl: string, reserved: Set<string>, startCounter = 1) {
  const baseSlug = generateSlug(title) || `linkedin-${sourceUrl.split(":").pop()}`;
  let counter = startCounter;
  while (true) {
    const slug = counter === 1 ? baseSlug : `${baseSlug}-${counter}`;
    if (!reserved.has(slug)) return { nextCounter: counter + 1, slug };
    counter += 1;
  }
}

export async function importLinkedInShorts(
  records: readonly NormalizedLinkedInShortImportRecord[]
): Promise<LinkedInShortImportSummary> {
  const importableRecords = records.filter(
    (record): record is NormalizedLinkedInShortImportRecord & { url: string } => record.url !== null
  );
  const db = getAdminFirestore();
  let posts = await getFirestoreAdminPosts(db);
  const reserved = new Set(posts.flatMap((post) => [post.slug, post.subSlug].filter((value): value is string => !!value)));
  let created = 0;
  let updated = 0;

  for (const record of importableRecords) {
    const existing = posts.find((post) => post.type === "SHORT" && post.linkedinUrl === record.url);
    const data = {
      title: record.title,
      content: record.content,
      excerpt: record.content.replace(/\s+/g, " ").slice(0, 200),
      published: true,
      type: "SHORT" as const,
      linkedinUrl: record.url,
      createdAt: record.publishedAt,
    };

    if (existing) {
      const next = await updateFirestorePost(db, existing.id, data);
      if (!next) throw new Error(`Firestore post disappeared during LinkedIn import: ${existing.id}`);
      posts = posts.map((post) => (post.id === next.id ? next : post));
      updated += 1;
      continue;
    }

    let { nextCounter, slug } = generateAvailableSlug(record.title, record.url, reserved);
    while (true) {
      try {
        const post = await createFirestorePost(db, { ...data, slug });
        posts.push(post);
        reserved.add(slug);
        created += 1;
        break;
      } catch (error) {
        if (!isUrlConflict(error)) throw error;
        ({ nextCounter, slug } = generateAvailableSlug(record.title, record.url, reserved, nextCounter));
      }
    }
  }

  return { imported: created + updated, skipped: records.length - importableRecords.length, created, updated };
}
