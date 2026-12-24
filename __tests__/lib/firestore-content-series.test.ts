import { describe, expect, it } from "vitest";
import { Timestamp, type DocumentData, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getFirestorePublicSeriesList, getFirestoreSeriesBySlug } from "@/lib/firebase/firestore-content";

type StoredDocument = { id: string; data: DocumentData };

function makeSnapshotDocument(document: StoredDocument): QueryDocumentSnapshot<DocumentData> {
  return {
    id: document.id,
    data: () => document.data,
    get: (field: string) => document.data[field],
  } as unknown as QueryDocumentSnapshot<DocumentData>;
}

function makeFirestore(documents: Record<string, StoredDocument[]>): Firestore {
  return {
    collection(collectionName: string) {
      const filters: Array<{ field: string; value: unknown }> = [];
      let orderBy: { field: string; direction: "asc" | "desc" } | undefined;

      const query = {
        where(field: string, _operator: string, value: unknown) {
          filters.push({ field, value });
          return query;
        },
        orderBy(field: string, direction: "asc" | "desc") {
          orderBy = { field, direction };
          return query;
        },
        select() {
          return query;
        },
        limit() {
          return query;
        },
        async get() {
          let matches = (documents[collectionName] ?? []).filter((document) =>
            filters.every((filter) => document.data[filter.field] === filter.value)
          );
          if (orderBy) {
            const { field, direction } = orderBy;
            matches = matches.sort((left, right) => {
              const leftValue = left.data[field] instanceof Timestamp ? left.data[field].toMillis() : 0;
              const rightValue = right.data[field] instanceof Timestamp ? right.data[field].toMillis() : 0;
              return direction === "asc" ? leftValue - rightValue : rightValue - leftValue;
            });
          }
          return { docs: matches.map(makeSnapshotDocument) };
        },
      };

      return query;
    },
  } as unknown as Firestore;
}

const createdAt = Timestamp.fromDate(new Date("2024-01-01T00:00:00.000Z"));
const updatedAt = Timestamp.fromDate(new Date("2024-02-01T00:00:00.000Z"));

function makeSeries(id: string, slug: string): StoredDocument {
  return {
    id,
    data: { name: "React 시리즈", slug, description: "React 글", createdAt, updatedAt },
  };
}

function makePost(
  id: string,
  data: Partial<DocumentData> & { slug: string; seriesId: string; published: boolean }
): StoredDocument {
  return {
    id,
    data: {
      title: "React 기초",
      content: "가".repeat(1_000),
      excerpt: "요약",
      type: "LONG",
      thumbnail: null,
      createdAt,
      ...data,
    },
  };
}

describe("Firestore series public reads", () => {
  const series = makeSeries("series-1", "react-series");
  const posts = [
    makePost("published-post", { slug: "react-basics", seriesId: "series-1", published: true }),
    makePost("draft-post", { slug: "react-draft", seriesId: "series-1", published: false }),
    makePost("suppressed-post", {
      slug: "웹앱에서-스플래시-스크린-만들기",
      seriesId: "series-1",
      published: true,
    }),
    makePost("other-series-post", { slug: "other-post", seriesId: "series-2", published: true }),
  ];

  it("series list counts published posts and excludes suppressed slugs", async () => {
    const result = await getFirestorePublicSeriesList(makeFirestore({ series: [series], posts }));

    expect(result).toEqual([
      {
        id: "series-1",
        name: "React 시리즈",
        slug: "react-series",
        description: "React 글",
        createdAt: createdAt.toDate(),
        updatedAt: updatedAt.toDate(),
        _count: { posts: 1 },
      },
    ]);
  });

  it("series detail returns only public published posts in createdAt order", async () => {
    const result = await getFirestoreSeriesBySlug(makeFirestore({ series: [series], posts }), "react-series");

    expect(result).toEqual({
      id: "series-1",
      name: "React 시리즈",
      slug: "react-series",
      description: "React 글",
      createdAt: createdAt.toDate(),
      updatedAt: updatedAt.toDate(),
      posts: [
        {
          id: "published-post",
          slug: "react-basics",
          title: "React 기초",
          excerpt: "요약",
          content: "가".repeat(1_000),
          type: "LONG",
          thumbnail: null,
          createdAt: createdAt.toDate(),
        },
      ],
    });
  });

  it("missing series slug returns null", async () => {
    const result = await getFirestoreSeriesBySlug(makeFirestore({ series: [series], posts }), "missing-series");

    expect(result).toBeNull();
  });
});
