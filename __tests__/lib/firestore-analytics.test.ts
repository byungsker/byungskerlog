import { describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { getFirestoreDistinctPostViewCounts, getFirestorePostViewerPage } from "@/lib/firebase/firestore-analytics";

describe("Firestore analytics", () => {
  it("viewer page keeps distinct visitor, IP, record, and pagination semantics", async () => {
    const viewedAt = [1, 2, 3, 4].map((day) => Timestamp.fromDate(new Date(`2026-08-0${day}T00:00:00.000Z`)));
    const rows = [
      {
        id: "view-1",
        data: () => ({ visitorId: "visitor-1", ipAddress: "203.0.113.7", userAgent: "browser", viewedAt: viewedAt[0] }),
      },
      {
        id: "view-2",
        data: () => ({ visitorId: "visitor-1", ipAddress: "203.0.113.7", userAgent: "browser", viewedAt: viewedAt[1] }),
      },
      {
        id: "view-3",
        data: () => ({ visitorId: null, ipAddress: "203.0.113.8", userAgent: "browser", viewedAt: viewedAt[2] }),
      },
      { id: "view-4", data: () => ({ visitorId: null, ipAddress: "unknown", userAgent: "", viewedAt: viewedAt[3] }) },
    ];
    const query = { where: vi.fn().mockReturnThis(), get: vi.fn().mockResolvedValue({ docs: rows }) };
    const firestore = {
      doc: vi
        .fn()
        .mockReturnValue({ get: vi.fn().mockResolvedValue({ exists: true, data: () => ({ title: "조회 글" }) }) }),
      collection: vi.fn().mockReturnValue(query),
    } as unknown as Firestore;

    const result = await getFirestorePostViewerPage(firestore, "post-1", { page: 1, limit: 2 });

    expect(result).toMatchObject({
      post: { id: "post-1", title: "조회 글" },
      summary: {
        uniqueVisitorCount: 2,
        uniqueIpCount: 2,
        viewRecords: 4,
        viewRecordsWithIp: 3,
        viewRecordsWithoutIp: 1,
      },
      records: [
        { ipAddress: "unknown", visitorId: null, userAgent: null, viewedAt: viewedAt[3].toDate() },
        { ipAddress: "203.0.113.8", visitorId: null, userAgent: "browser", viewedAt: viewedAt[2].toDate() },
      ],
      pagination: { page: 1, limit: 2, total: 4, totalPages: 2 },
    });
    expect(query.where).toHaveBeenCalledWith("postId", "==", "post-1");
  });

  it("counts distinct visitors from view events within the requested date interval", async () => {
    const rows = [
      {
        id: "view-1",
        data: {
          postId: "post-1",
          visitorId: "visitor-1",
          ipAddress: "203.0.113.1",
          viewedAt: "2026-08-10T00:00:00.000Z",
        },
      },
      {
        id: "view-2",
        data: {
          postId: "post-1",
          visitorId: "visitor-1",
          ipAddress: "203.0.113.2",
          viewedAt: "2026-08-11T00:00:00.000Z",
        },
      },
      {
        id: "view-3",
        data: { postId: "post-1", visitorId: "visitor-2", ipAddress: null, viewedAt: "2026-08-12T00:00:00.000Z" },
      },
      {
        id: "view-4",
        data: { postId: "post-1", visitorId: "visitor-3", ipAddress: null, viewedAt: "2026-09-01T00:00:00.000Z" },
      },
      {
        id: "view-5",
        data: { postId: "post-2", visitorId: "visitor-1", ipAddress: null, viewedAt: "2026-08-12T00:00:00.000Z" },
      },
    ];
    const filters: Array<{ field: string; operator: string; value: unknown }> = [];
    const query = {
      where(field: string, operator: string, value: unknown) {
        filters.push({ field, operator, value });
        return this;
      },
      select: vi.fn().mockReturnThis(),
      async get() {
        const matches = rows.filter((row) =>
          filters.every(({ field, operator, value }) => {
            const actual = row.data[field as keyof typeof row.data];
            if (operator === "in") return Array.isArray(value) && value.includes(actual);
            if (operator === ">=" || operator === "<") {
              const actualDate = new Date(String(actual)).getTime();
              const expectedDate = value instanceof Date ? value.getTime() : Number(value);
              return operator === ">=" ? actualDate >= expectedDate : actualDate < expectedDate;
            }
            return actual === value;
          })
        );
        return { docs: matches.map((row) => ({ id: row.id, data: () => row.data })) };
      },
    };
    const firestore = { collection: vi.fn().mockReturnValue(query) } as unknown as Firestore;
    const dateRange = { gte: new Date("2026-08-01T00:00:00.000Z"), lt: new Date("2026-09-01T00:00:00.000Z") };

    const result = await getFirestoreDistinctPostViewCounts(firestore, ["post-1"], dateRange);

    expect(result).toEqual([{ postId: "post-1", count: 2 }]);
    expect(filters).toEqual([
      { field: "postId", operator: "in", value: ["post-1"] },
      { field: "viewedAt", operator: ">=", value: dateRange.gte },
      { field: "viewedAt", operator: "<", value: dateRange.lt },
    ]);
  });
});
