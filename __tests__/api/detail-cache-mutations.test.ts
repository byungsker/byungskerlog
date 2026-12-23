import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { mockPrisma, resetPrismaMocks } from "../mocks/prisma";

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/auth", () => ({ getAuthUser: vi.fn(), isAuthorizedAdmin: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));

import { getAuthUser, isAuthorizedAdmin } from "@/lib/auth";
import { POST as bulk } from "@/app/api/posts/bulk/route";
import { POST as create } from "@/app/api/posts/route";
import { PATCH, DELETE } from "@/app/api/posts/[id]/route";
import { PATCH as alias } from "@/app/api/posts/[id]/sub-slug/route";
import { PATCH as updateSeries, DELETE as deleteSeries } from "@/app/api/series/[id]/route";
import { affectedDetailSlugs, detailCacheSelect, type DetailCachePost } from "@/lib/detail-cache";

function row(id: string, timestamp: number, details: Partial<DetailCachePost> = {}): DetailCachePost {
  return {
    id,
    slug: id,
    subSlug: null,
    published: true,
    type: "LONG",
    seriesId: null,
    linkedShortPostId: null,
    tags: [],
    createdAt: new Date(timestamp),
    ...details,
  };
}

function fixture(published = true) {
  return [
    row("far", 0),
    row("short-prev", 10, { type: "SHORT" }),
    row("long-prev", 20),
    row("changed", 30, {
      subSlug: "old-alias",
      published,
      type: "SHORT",
      seriesId: "old-series",
      tags: [{ name: "old-tag" }],
    }),
    row("long-next", 40),
    row("long-next-tie", 40),
    row("short-next", 50, { type: "SHORT" }),
    row("series-peer", 60, { seriesId: "old-series" }),
    row("tag-peer", 70, { tags: [{ name: "old-tag" }] }),
    row("linked", 80, { linkedShortPostId: "changed" }),
    row("new-tag-peer", 90, { tags: [{ name: "new-tag" }] }),
    row("new-series-peer", 100, { seriesId: "new-series" }),
  ];
}

function snapshots(before: DetailCachePost[], after: DetailCachePost[]) {
  mockPrisma.post.findMany.mockResolvedValueOnce(before).mockResolvedValueOnce(after);
}

function request(method: string, body?: object) {
  return new NextRequest("http://localhost/api/test", {
    method,
    ...(body && { body: JSON.stringify(body) }),
  });
}

const params = { params: Promise.resolve({ id: "changed" }) };
const paths = vi.mocked(revalidatePath);

function expectPaths(...slugs: string[]) {
  for (const slug of slugs) {
    expect(paths).toHaveBeenCalledWith(`/posts/${slug}`);
    expect(paths).toHaveBeenCalledWith(`/short/${slug}`);
  }
}
function expectBounded() {
  expect(paths).not.toHaveBeenCalledWith("/posts/far");
  expect(paths).not.toHaveBeenCalledWith("/short/far");
  expect(paths).not.toHaveBeenCalledWith("/posts/[slug]", "page");
  expect(paths).not.toHaveBeenCalledWith("/short/[slug]", "page");
}

describe("CMS 변경에 영향을 받는 상세 글 캐시", () => {
  beforeEach(() => {
    resetPrismaMocks();
    vi.clearAllMocks();
    vi.mocked(getAuthUser).mockResolvedValue({ id: "admin" } as Awaited<ReturnType<typeof getAuthUser>>);
    vi.mocked(isAuthorizedAdmin).mockReturnValue(true);
  });

  it.each(["publish", "unpublish", "delete"] as const)(
    "일괄 %s 후 상세·별칭·관계 캐시를 무효화한다",
    async (action) => {
      const before = fixture(action !== "publish");
      const after = action === "delete" ? before.filter(({ id }) => id !== "changed") : fixture(action === "publish");
      snapshots(before, after);
      mockPrisma.post.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.post.deleteMany.mockResolvedValue({ count: 1 });

      expect((await bulk(request("POST", { action, postIds: ["changed"] }))).status).toBe(200);
      expectPaths(
        "changed",
        "old-alias",
        "short-prev",
        "short-next",
        "long-prev",
        "long-next",
        "long-next-tie",
        "series-peer",
        "tag-peer",
        "linked"
      );
      expectBounded();
      expect(mockPrisma.post.findMany).toHaveBeenCalledWith({ select: detailCacheSelect });
      const mutation = action === "delete" ? mockPrisma.post.deleteMany : mockPrisma.post.updateMany;
      expect(mockPrisma.post.findMany.mock.invocationCallOrder[0]).toBeLessThan(mutation.mock.invocationCallOrder[0]);
    }
  );

  it("SHORT 단독 생성은 기존 404/redirect 및 인접 상세 경로를 무효화한다", async () => {
    const after = fixture();
    snapshots(
      after.filter(({ id }) => id !== "changed"),
      after
    );
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.create.mockResolvedValue(after[3]);
    expect(
      (
        await create(
          request("POST", { title: "새 글", slug: "changed", content: "본문", type: "SHORT", published: true })
        )
      ).status
    ).toBe(201);
    expectPaths("changed", "old-alias", "short-next", "long-prev");
    expectBounded();
  });

  it("연결 LONG + SHORT 생성은 두 상세 주소를 무효화한다", async () => {
    const long = row("new-long", 30, { linkedShortPostId: "new-short" });
    const short = row("new-short", 30, { type: "SHORT" });
    snapshots([], [long, short]);
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.create.mockResolvedValueOnce(long).mockResolvedValueOnce(short);
    mockPrisma.post.update.mockResolvedValue(long);
    expect(
      (
        await create(
          request("POST", {
            title: "새 글",
            slug: "new-long",
            content: "본문",
            type: "LONG",
            createShortPost: true,
            shortPostSlug: "new-short",
            shortPostContent: "요약",
          })
        )
      ).status
    ).toBe(201);
    expectPaths("new-long", "new-short");
  });

  it("연결 단계 실패 시 이미 생성된 두 글의 상세 주소를 무효화한다", async () => {
    const long = row("new-long", 30);
    const short = row("new-short", 30, { type: "SHORT" });
    snapshots([], [long, short]);
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.create.mockResolvedValueOnce(long).mockResolvedValueOnce(short);
    mockPrisma.post.update.mockRejectedValue(new Error("link failed"));
    expect(
      (
        await create(
          request("POST", {
            title: "새 글",
            slug: "new-long",
            content: "본문",
            type: "LONG",
            createShortPost: true,
            shortPostSlug: "new-short",
            shortPostContent: "요약",
          })
        )
      ).status
    ).toBe(500);
    expectPaths("new-long", "new-short");
  });

  it.each([true, false])("개별 공개 상태를 %s로 수정하면 상세·의존 캐시를 무효화한다", async (published) => {
    const before = fixture(!published);
    const after = fixture(published);
    snapshots(before, after);
    mockPrisma.post.update.mockResolvedValue(after[3]);
    expect((await PATCH(request("PATCH", { published }), params)).status).toBe(200);
    expectPaths("changed", "old-alias", "short-prev", "short-next", "linked", "series-peer", "tag-peer");
    expectBounded();
  });

  it("쓰기 전 스냅샷 실패 시 변경을 실행하지 않는다", async () => {
    mockPrisma.post.findMany.mockRejectedValueOnce(new Error("snapshot failed"));
    expect((await bulk(request("POST", { action: "delete", postIds: ["changed"] }))).status).toBe(500);
    expect(mockPrisma.post.deleteMany).not.toHaveBeenCalled();
    expect(paths).not.toHaveBeenCalled();
  });

  it("개별 PATCH에서 이전·새 slug/type/tag/series 관계를 무효화한다", async () => {
    const before = fixture();
    const after = before.map((post) =>
      post.id === "changed"
        ? {
            ...post,
            slug: "new-name",
            subSlug: "new-alias",
            type: "LONG" as const,
            seriesId: "new-series",
            tags: [{ name: "new-tag" }],
          }
        : post
    );
    snapshots(before, after);
    mockPrisma.post.findUnique.mockResolvedValue(before[3]);
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.update.mockResolvedValue(after[3]);
    expect(
      (
        await PATCH(
          request("PATCH", { slug: "new-name", subSlug: "new-alias", type: "LONG", seriesId: "new-series" }),
          params
        )
      ).status
    ).toBe(200);
    expectPaths(
      "changed",
      "old-alias",
      "new-name",
      "new-alias",
      "series-peer",
      "new-series-peer",
      "tag-peer",
      "new-tag-peer",
      "linked",
      "short-prev",
      "short-next"
    );
    expectBounded();
  });

  it("개별 삭제 후 이전 상세와 의존 글을 무효화한다", async () => {
    const before = fixture();
    snapshots(
      before,
      before.filter(({ id }) => id !== "changed")
    );
    mockPrisma.post.findUnique.mockResolvedValue(before[3]);
    mockPrisma.post.delete.mockResolvedValue(before[3]);
    expect((await DELETE(request("DELETE"), params)).status).toBe(200);
    expectPaths("changed", "old-alias", "series-peer", "tag-peer", "short-next", "linked");
    expectBounded();
  });

  it("별칭 수정 후 양쪽 경로와 이전 별칭을 무효화한다", async () => {
    const before = fixture();
    const after = before.map((post) => (post.id === "changed" ? { ...post, subSlug: "new-alias" } : post));
    snapshots(before, after);
    mockPrisma.post.findUnique.mockResolvedValue(before[3]);
    mockPrisma.post.findFirst.mockResolvedValue(null);
    mockPrisma.post.update.mockResolvedValue(after[3]);
    expect((await alias(request("PATCH", { subSlug: "new-alias" }), params)).status).toBe(200);
    expectPaths("changed", "old-alias", "new-alias");
    expectBounded();
  });

  it.each(["PATCH", "DELETE"] as const)("시리즈 %s 후 기존 소속 글 상세를 무효화한다", async (method) => {
    const before = fixture();
    const after =
      method === "DELETE"
        ? before.map((post) => (post.seriesId === "old-series" ? { ...post, seriesId: null } : post))
        : before;
    snapshots(before, after);
    mockPrisma.series.update.mockResolvedValue({ id: "old-series", name: "새 이름" });
    mockPrisma.series.delete.mockResolvedValue({ id: "old-series" });
    const handler = method === "PATCH" ? updateSeries : deleteSeries;
    expect(
      (
        await handler(request(method, method === "PATCH" ? { name: "새 이름" } : undefined), {
          params: Promise.resolve({ id: "old-series" }),
        })
      ).status
    ).toBe(200);
    expectPaths("changed", "old-alias", "series-peer");
    expect(paths).not.toHaveBeenCalledWith("/posts/tag-peer");
    expectBounded();
  });

  it("쓰기 후 새 스냅샷 조회 실패는 상세 패턴 무효화로 안전하게 폴백한다", async () => {
    mockPrisma.post.findMany.mockResolvedValueOnce(fixture()).mockRejectedValueOnce(new Error("DB unavailable"));
    mockPrisma.post.deleteMany.mockResolvedValue({ count: 1 });
    expect((await bulk(request("POST", { action: "delete", postIds: ["changed"] }))).status).toBe(200);
    expectPaths("changed", "old-alias");
    expect(paths).toHaveBeenCalledWith("/posts/[slug]", "page");
    expect(paths).toHaveBeenCalledWith("/short/[slug]", "page");
  });

  it("비공개 글의 제목 변경도 연결된 공개 상세를 무효화한다", () => {
    const before = fixture(false);
    const actual = affectedDetailSlugs(before, before, ["changed"]);
    expect(actual).toContain("linked");
    expect(actual).not.toContain("far");
    expect(actual).not.toContain("tag-peer");
  });
});
