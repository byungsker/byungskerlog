import { describe, expect, it } from "vitest";
import { Timestamp, type DocumentData, type Firestore, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import {
  getFirestoreBookById,
  getFirestoreBookBySlug,
  getFirestoreBookList,
  getFirestorePageBySlug,
  getFirestoreFeedPosts,
  getFirestoreIndexablePostCount,
  getFirestorePublicPostArchive,
  getFirestorePublicContributionPosts,
  getFirestorePublishedAnalyticsPosts,
  getFirestorePublishedPostIdBySlug,
  getFirestorePublicPostsBySlugs,
  getFirestorePublicTagList,
  getFirestorePublicPostArchivePage,
  getFirestorePublicSeriesList,
  getFirestorePostBySlug,
  getFirestoreSeriesBySlug,
  getFirestoreSitemapData,
  getFirestoreTagPageData,
} from "@/lib/firebase/firestore-content";

type StoredDocument = { id: string; data: DocumentData };

interface MockQuery {
  where(field: string, operator: string, value: unknown): MockQuery;
  orderBy(field: string, direction: "asc" | "desc"): MockQuery;
  select(...fields: string[]): MockQuery;
  limit(value: number): MockQuery;
  startAfter(document: { id: string }): MockQuery;
  count(): { get(): Promise<{ data(): { count: number } }> };
  get(): Promise<{ docs: QueryDocumentSnapshot<DocumentData>[] }>;
}

interface MockFilter {
  field: string;
  operator: string;
  value: unknown;
}

function makeSnapshotDocument(document: StoredDocument): QueryDocumentSnapshot<DocumentData> {
  return {
    id: document.id,
    data: () => document.data,
    get: (field: string) => document.data[field],
    ref: {
      get: async () => ({ id: document.id, exists: true, data: () => document.data }),
    },
  } as unknown as QueryDocumentSnapshot<DocumentData>;
}

function makeFirestore(documents: Record<string, StoredDocument[]>): Firestore {
  const makeQuery = (
    collectionName: string,
    filters: MockFilter[] = [],
    orderBy?: { field: string; direction: "asc" | "desc" },
    cursorId?: string,
    limit = Number.POSITIVE_INFINITY
  ): MockQuery => {
    const query = {
      where(field: string, _operator: string, value: unknown) {
        return makeQuery(collectionName, [...filters, { field, operator: _operator, value }], orderBy, cursorId, limit);
      },
      orderBy(field: string, direction: "asc" | "desc") {
        return makeQuery(collectionName, filters, { field, direction }, cursorId, limit);
      },
      select() {
        return makeQuery(collectionName, filters, orderBy, cursorId, limit);
      },
      limit(nextLimit: number) {
        return makeQuery(collectionName, filters, orderBy, cursorId, nextLimit);
      },
      startAfter(document: { id: string }) {
        return makeQuery(collectionName, filters, orderBy, document.id, limit);
      },
      count() {
        return {
          get: async () => ({
            data: () => ({
              count: (documents[collectionName] ?? []).filter((document) =>
                filters.every((filter) => matchesFilter(document, filter))
              ).length,
            }),
          }),
        };
      },
      async get() {
        let matches = (documents[collectionName] ?? []).filter((document) =>
          filters.every((filter) => matchesFilter(document, filter))
        );
        if (orderBy) {
          const { field, direction } = orderBy;
          matches = matches.sort((left, right) => {
            const leftValue = left.data[field] instanceof Timestamp ? left.data[field].toMillis() : 0;
            const rightValue = right.data[field] instanceof Timestamp ? right.data[field].toMillis() : 0;
            return direction === "asc" ? leftValue - rightValue : rightValue - leftValue;
          });
        }
        if (cursorId) {
          const cursorIndex = matches.findIndex((document) => document.id === cursorId);
          if (cursorIndex >= 0) matches = matches.slice(cursorIndex + 1);
        }
        return { docs: matches.slice(0, limit).map(makeSnapshotDocument) };
      },
    };

    return query;
  };

  return {
    collection(collectionName: string) {
      return makeQuery(collectionName);
    },
    doc(path: string) {
      const [collectionName, id] = path.split("/");
      const document = (documents[collectionName] ?? []).find((candidate) => candidate.id === id);
      return {
        async get() {
          return {
            exists: Boolean(document),
            data: () => document?.data,
          };
        },
      };
    },
  } as unknown as Firestore;
}

function matchesFilter(document: StoredDocument, filter: MockFilter): boolean {
  if (filter.operator === "array-contains") {
    return Array.isArray(document.data[filter.field]) && document.data[filter.field].includes(filter.value);
  }
  if (filter.operator === ">=" || filter.operator === "<") {
    const value = document.data[filter.field];
    const actual =
      value instanceof Timestamp ? value.toMillis() : value instanceof Date ? value.getTime() : Number(value);
    const expected =
      filter.value instanceof Timestamp
        ? filter.value.toMillis()
        : filter.value instanceof Date
          ? filter.value.getTime()
          : Number(filter.value);
    return filter.operator === ">=" ? actual >= expected : actual < expected;
  }
  return document.data[filter.field] === filter.value;
}

const createdAt = Timestamp.fromDate(new Date("2024-01-01T00:00:00.000Z"));
const updatedAt = Timestamp.fromDate(new Date("2024-02-01T00:00:00.000Z"));
const olderFinishedAt = Timestamp.fromDate(new Date("2023-12-01T00:00:00.000Z"));
const newerFinishedAt = Timestamp.fromDate(new Date("2024-03-01T00:00:00.000Z"));

function makeSeries(id: string, slug: string): StoredDocument {
  return {
    id,
    data: { id, name: "React 시리즈", slug, description: "React 글", createdAt, updatedAt },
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
      updatedAt,
      ...data,
    },
  };
}

function makeBook(id: string, slug: string, finishedAt: Timestamp | null): StoredDocument {
  return {
    id,
    data: {
      title: slug,
      author: "저자",
      slug,
      coverImage: null,
      startedAt: null,
      finishedAt,
      summary: null,
      createdAt,
      updatedAt,
    },
  };
}

function makePage(id: string, slug: string): StoredDocument {
  return {
    id,
    data: { slug, title: "소개", content: "페이지 본문", createdAt, updatedAt },
  };
}

describe("Firestore public reads", () => {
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

  it("slug 조회는 published 게시글만 반환한다", async () => {
    const db = makeFirestore({ posts });

    await expect(getFirestorePostBySlug(db, "react-basics")).resolves.toMatchObject({ slug: "react-basics" });
    await expect(getFirestorePostBySlug(db, "react-draft")).resolves.toBeNull();
  });

  it("book list counts linked posts and keeps finished-date descending order", async () => {
    const result = await getFirestoreBookList(
      makeFirestore({
        books: [
          makeBook("book-old", "old-book", olderFinishedAt),
          makeBook("book-unfinished", "unfinished-book", null),
          makeBook("book-new", "new-book", newerFinishedAt),
        ],
        posts: [
          { id: "post-1", data: { bookId: "book-old" } },
          { id: "post-2", data: { bookId: "book-new" } },
          { id: "post-3", data: { bookId: "book-new" } },
        ],
      })
    );

    expect(result.map((book) => book.slug)).toEqual(["unfinished-book", "new-book", "old-book"]);
    expect(result.map((book) => book._count.posts)).toEqual([0, 2, 1]);
  });

  it("book detail reads its related posts in created-date descending order", async () => {
    const result = await getFirestoreBookBySlug(
      makeFirestore({
        books: [makeBook("book-1", "clean-code", newerFinishedAt)],
        posts: [
          {
            id: "post-old",
            data: {
              bookId: "book-1",
              title: "오래된 글",
              slug: "old-post",
              excerpt: null,
              createdAt: Timestamp.fromDate(new Date("2024-01-01T00:00:00.000Z")),
            },
          },
          {
            id: "post-new",
            data: {
              bookId: "book-1",
              title: "최근 글",
              slug: "new-post",
              excerpt: "요약",
              createdAt: Timestamp.fromDate(new Date("2024-02-01T00:00:00.000Z")),
            },
          },
        ],
      }),
      "clean-code"
    );

    expect(result?.posts.map((post) => post.slug)).toEqual(["new-post", "old-post"]);
  });

  it("book API detail preserves post scalar fields without Firestore tag references", async () => {
    const result = await getFirestoreBookById(
      makeFirestore({
        books: [makeBook("book-1", "clean-code", newerFinishedAt)],
        posts: [
          {
            id: "post-1",
            data: {
              bookId: "book-1",
              title: "관련 글",
              slug: "related-post",
              content: "글 내용",
              tagIds: ["tag-1"],
              createdAt,
              updatedAt,
            },
          },
        ],
      }),
      "book-1"
    );

    expect(result?.posts[0]).toMatchObject({ id: "post-1", title: "관련 글", content: "글 내용" });
    expect(result?.posts[0]).not.toHaveProperty("tagIds");
  });

  it("public archive loads all visible posts across pages", async () => {
    const result = await getFirestorePublicPostArchive(
      makeFirestore({
        posts: [
          ...posts,
          makePost("published-short", { slug: "short-post", seriesId: "series-1", published: true, type: "SHORT" }),
        ],
      })
    );

    expect(result.map((post) => post.slug).sort()).toEqual(["other-post", "react-basics", "short-post"]);
  });

  it("historical popular lookup returns only published long posts for requested slugs", async () => {
    const result = await getFirestorePublicPostsBySlugs(
      makeFirestore({
        posts: [
          ...posts,
          makePost("published-short", { slug: "short-post", seriesId: "series-1", published: true, type: "SHORT" }),
        ],
      }),
      ["react-basics", "short-post", "react-draft", "react-basics"]
    );

    expect(result.map((post) => post.slug)).toEqual(["react-basics"]);
  });

  it("page lookup returns the page identified by slug", async () => {
    const result = await getFirestorePageBySlug(makeFirestore({ pages: [makePage("page-1", "about")] }), "about");

    expect(result).toMatchObject({ id: "page-1", slug: "about", title: "소개", content: "페이지 본문" });
  });

  it("contribution posts include only public published posts in date order", async () => {
    const result = await getFirestorePublicContributionPosts(
      makeFirestore({
        posts: [
          ...posts,
          makePost("new-post", {
            slug: "new-post",
            seriesId: "series-1",
            published: true,
            createdAt: Timestamp.fromDate(new Date("2024-03-01T00:00:00.000Z")),
          }),
        ],
      })
    );

    expect(result.map((post) => post.slug)).toEqual(["new-post", "react-basics", "other-post"]);
  });

  it("published post ID lookup supports sub-slugs and type filters", async () => {
    const result = await getFirestorePublishedPostIdBySlug(
      makeFirestore({
        posts: [
          makePost("long-post", {
            slug: "canonical-post",
            subSlug: "legacy-post",
            seriesId: "series-1",
            published: true,
            type: "LONG",
          }),
          makePost("short-post", {
            slug: "short-post",
            seriesId: "series-1",
            published: true,
            type: "SHORT",
          }),
        ],
      }),
      "legacy-post",
      { includeSubSlug: true, type: "LONG" }
    );

    expect(result).toBe("long-post");
  });

  it("analytics post lookup filters published posts by type and UTC date range and resolves tags", async () => {
    const result = await getFirestorePublishedAnalyticsPosts(
      makeFirestore({
        posts: [
          makePost("in-range", {
            slug: "in-range",
            seriesId: "series-1",
            published: true,
            type: "LONG",
            createdAt: Timestamp.fromDate(new Date("2024-01-15T12:00:00.000Z")),
            tagIds: ["tag-1"],
          }),
          makePost("old-post", {
            slug: "old-post",
            seriesId: "series-1",
            published: true,
            type: "LONG",
            createdAt: Timestamp.fromDate(new Date("2023-12-31T23:59:59.000Z")),
          }),
          makePost("short-post", {
            slug: "short-post",
            seriesId: "series-1",
            published: true,
            type: "SHORT",
            createdAt: Timestamp.fromDate(new Date("2024-01-15T12:00:00.000Z")),
          }),
          makePost("draft-post", {
            slug: "draft-post",
            seriesId: "series-1",
            published: false,
            type: "LONG",
            createdAt: Timestamp.fromDate(new Date("2024-01-15T12:00:00.000Z")),
          }),
        ],
        tags: [{ id: "tag-1", data: { name: "React" } }],
      }),
      {
        type: "LONG",
        includeTags: true,
        createdAt: {
          gte: new Date("2024-01-01T00:00:00.000Z"),
          lt: new Date("2024-02-01T00:00:00.000Z"),
        },
      }
    );

    expect(result).toEqual([
      {
        id: "in-range",
        title: "React 기초",
        slug: "in-range",
        createdAt: new Date("2024-01-15T12:00:00.000Z"),
        tags: [{ name: "React" }],
      },
    ]);
  });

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

  it("sitemap data includes published public posts and their relationships", async () => {
    const db = makeFirestore({
      posts,
      series: [series],
      tags: [{ id: "tag-1", data: { name: "Firebase", updatedAt } }],
    });

    const result = await getFirestoreSitemapData(db);

    expect(result.posts.map((post) => post.slug).sort()).toEqual(["other-post", "react-basics"]);
    expect(result.posts[0]).toMatchObject({ seriesId: "series-1", tagIds: [] });
    expect(result.series).toEqual([{ id: "series-1", slug: "react-series", updatedAt: updatedAt.toDate() }]);
    expect(result.tags).toEqual([{ id: "tag-1", name: "Firebase", updatedAt: updatedAt.toDate() }]);
  });

  it("RSS reads enough pages to return 20 public posts after suppressed slugs", async () => {
    const orderedPosts = [
      makePost("suppressed-post", {
        slug: "웹앱에서-스플래시-스크린-만들기",
        seriesId: "series-1",
        published: true,
        createdAt: Timestamp.fromDate(new Date("2024-02-01T00:00:00.000Z")),
      }),
      ...Array.from({ length: 19 }, (_, index) =>
        makePost(`public-${index + 1}`, {
          slug: `public-${index + 1}`,
          seriesId: "series-1",
          published: true,
          createdAt: Timestamp.fromDate(new Date(`2024-01-${String(21 - index).padStart(2, "0")}T00:00:00.000Z`)),
        })
      ),
      makePost("suppressed-post-after-page", {
        slug: "웹앱에서-스플래시-스크린-만들기",
        seriesId: "series-1",
        published: true,
        createdAt: Timestamp.fromDate(new Date("2024-01-02T12:00:00.000Z")),
      }),
      makePost("public-20", {
        slug: "public-20",
        seriesId: "series-1",
        published: true,
        createdAt: Timestamp.fromDate(new Date("2024-01-02T00:00:00.000Z")),
      }),
    ];

    const result = await getFirestoreFeedPosts(makeFirestore({ posts: orderedPosts }));

    expect(result).toHaveLength(20);
    expect(result.map((post) => post.slug)).not.toContain("웹앱에서-스플래시-스크린-만들기");
    expect(result.map((post) => post.slug)).toContain("public-20");
    expect(result[0].slug).toBe("public-1");
  });

  it("public post archive paginates past suppressed slugs and joins tag and series data", async () => {
    const newerPost = makePost("newer-post", {
      slug: "newer-post",
      seriesId: "series-1",
      published: true,
      tagIds: ["tag-1"],
      createdAt: Timestamp.fromDate(new Date("2024-01-03T00:00:00.000Z")),
    });
    const olderPost = makePost("older-post", {
      slug: "older-post",
      seriesId: "series-1",
      published: true,
      tagIds: ["tag-1"],
      createdAt: Timestamp.fromDate(new Date("2024-01-02T00:00:00.000Z")),
    });
    const suppressedPost = makePost("suppressed-long", {
      slug: "웹앱에서-스플래시-스크린-만들기",
      seriesId: "series-1",
      published: true,
    });
    const db = makeFirestore({
      posts: [newerPost, olderPost, suppressedPost],
      series: [series],
      tags: [{ id: "tag-1", data: { id: "tag-1", name: "Firebase", updatedAt } }],
    });

    const firstPage = await getFirestorePublicPostArchivePage(db, { type: "LONG", page: 1, limit: 1 });
    const secondPage = await getFirestorePublicPostArchivePage(db, { type: "LONG", page: 2, limit: 1 });

    expect(firstPage.posts.map((post) => post.slug)).toEqual(["newer-post"]);
    expect(firstPage.posts[0]).toMatchObject({ tags: ["Firebase"], series: { id: "series-1", slug: "react-series" } });
    expect(firstPage.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });
    expect(secondPage.posts.map((post) => post.slug)).toEqual(["older-post"]);
  });

  it("indexable post count excludes thin and suppressed posts", async () => {
    const db = makeFirestore({
      posts: [
        makePost("indexable", { slug: "indexable", seriesId: "series-1", published: true }),
        makePost("thin", {
          slug: "thin",
          seriesId: "series-1",
          published: true,
          content: "가".repeat(999),
        }),
        makePost("suppressed-long", {
          slug: "웹앱에서-스플래시-스크린-만들기",
          seriesId: "series-1",
          published: true,
          content: "가".repeat(2_000),
        }),
      ],
    });

    await expect(getFirestoreIndexablePostCount(db, "LONG")).resolves.toBe(1);
  });

  it("tag list counts only public indexable posts and returns visible tags", async () => {
    const tagDocuments = [
      { id: "tag-1", data: { name: "Firebase", slug: "firebase", updatedAt } },
      { id: "tag-2", data: { name: "Thin", slug: "thin", updatedAt } },
    ];
    const tagPosts = [
      makePost("tag-long", {
        slug: "tag-long",
        seriesId: "series-1",
        published: true,
        tagIds: ["tag-1"],
      }),
      makePost("tag-short", {
        slug: "tag-short",
        seriesId: "series-1",
        published: true,
        type: "SHORT",
        content: "가".repeat(300),
        tagIds: ["tag-1"],
      }),
      makePost("tag-thin", {
        slug: "tag-thin",
        seriesId: "series-1",
        published: true,
        type: "SHORT",
        content: "가".repeat(299),
        tagIds: ["tag-1", "tag-2"],
      }),
      makePost("tag-suppressed", {
        slug: "웹앱에서-스플래시-스크린-만들기",
        seriesId: "series-1",
        published: true,
        tagIds: ["tag-1"],
      }),
    ];

    const result = await getFirestorePublicTagList(makeFirestore({ tags: tagDocuments, posts: tagPosts }));

    expect(result).toEqual([{ id: "tag-1", slug: "firebase", tag: "Firebase", count: 2 }]);
  });

  it("tag detail returns published public posts and indexable count", async () => {
    const db = makeFirestore({
      tags: [{ id: "tag-1", data: { id: "tag-1", name: "Firebase", slug: "firebase", updatedAt } }],
      posts: [
        makePost("tag-long", {
          slug: "tag-long",
          seriesId: "series-1",
          published: true,
          tagIds: ["tag-1"],
          createdAt: Timestamp.fromDate(new Date("2024-01-02T00:00:00.000Z")),
        }),
        makePost("tag-draft", { slug: "tag-draft", seriesId: "series-1", published: false, tagIds: ["tag-1"] }),
        makePost("tag-suppressed", {
          slug: "웹앱에서-스플래시-스크린-만들기",
          seriesId: "series-1",
          published: true,
          tagIds: ["tag-1"],
        }),
      ],
    });

    const result = await getFirestoreTagPageData(db, "Firebase");

    expect(result).toMatchObject({ id: "tag-1", name: "Firebase", slug: "firebase", indexablePostCount: 1 });
    expect(result?.posts.map((post) => post.slug)).toEqual(["tag-long"]);
    expect(result?.posts[0].tags).toEqual(["Firebase"]);
  });
});
