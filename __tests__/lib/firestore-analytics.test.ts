import { describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase-admin/firestore";
import { getFirestorePostViewerPage } from "@/lib/firebase/firestore-analytics";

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
});
