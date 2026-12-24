import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFile, mockBucketReference, mockGetBucket, mockGetAdminStorage, mockGetDownloadURL } = vi.hoisted(() => ({
  mockFile: { save: vi.fn() },
  mockBucketReference: { file: vi.fn() },
  mockGetBucket: vi.fn(),
  mockGetAdminStorage: vi.fn(),
  mockGetDownloadURL: vi.fn(),
}));

vi.mock("@/lib/firebase/admin", () => ({
  getAdminStorage: mockGetAdminStorage,
  getFirebaseStorageBucketName: () => "byungskerlog-sql-connect-poc.firebasestorage.app",
}));
vi.mock("firebase-admin/storage", () => ({ getDownloadURL: mockGetDownloadURL }));

import { storePublicImage } from "@/lib/firebase/storage";

describe("Firebase Storage image upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFile.save.mockResolvedValue(undefined);
    mockBucketReference.file.mockReturnValue(mockFile);
    mockGetBucket.mockReturnValue(mockBucketReference);
    mockGetAdminStorage.mockReturnValue({ bucket: mockGetBucket });
    mockGetDownloadURL.mockResolvedValue("https://firebasestorage.googleapis.com/v0/b/test/o/image.png?alt=media&token=test");
  });

  it("이미지 메타데이터와 다운로드 token을 설정하고 기존 API 응답에 쓸 public URL을 반환한다", async () => {
    const bytes = Buffer.from("image-bytes");

    await expect(storePublicImage("uploads/image.png", bytes, "image/png")).resolves.toEqual({
      url: "https://firebasestorage.googleapis.com/v0/b/test/o/image.png?alt=media&token=test",
      pathname: "uploads/image.png",
      contentType: "image/png",
    });

    expect(mockGetBucket).toHaveBeenCalledWith("byungskerlog-sql-connect-poc.firebasestorage.app");
    expect(mockBucketReference.file).toHaveBeenCalledWith("uploads/image.png");
    expect(mockFile.save).toHaveBeenCalledWith(
      bytes,
      expect.objectContaining({
        resumable: false,
        metadata: expect.objectContaining({
          contentType: "image/png",
          cacheControl: "public, max-age=31536000, immutable",
          metadata: { firebaseStorageDownloadTokens: expect.any(String) },
        }),
      })
    );
    expect(mockGetDownloadURL).toHaveBeenCalledWith(mockFile);
  });
});
