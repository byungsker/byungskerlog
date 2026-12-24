import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGetAuthUserFromSession } = vi.hoisted(() => ({
  mockGetAuthUserFromSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  FIREBASE_SESSION_COOKIE: "byungskerlog_session",
  getAuthUserFromSession: mockGetAuthUserFromSession,
  isAuthorizedAdmin: (user: { primaryEmail: string | null; primaryEmailVerified: boolean }) =>
    user.primaryEmailVerified && user.primaryEmail?.toLowerCase() === "extreme0728@gmail.com",
}));

import { proxy } from "@/proxy";

describe("Firebase Proxy 인증 및 권한 검사", () => {
  beforeEach(() => {
    mockGetAuthUserFromSession.mockReset();
  });

  it("verified 관리자 session은 admin 페이지를 통과한다", async () => {
    mockGetAuthUserFromSession.mockResolvedValue({
      id: "firebase-admin",
      primaryEmail: "extreme0728@gmail.com",
      primaryEmailVerified: true,
    });

    const response = await proxy(
      new NextRequest("https://preview.example.com/admin/posts", {
        headers: { cookie: "byungskerlog_session=signed-session" },
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(mockGetAuthUserFromSession).toHaveBeenCalledWith("signed-session");
  });

  it("비로그인 사용자는 로그인 뒤 원래 admin route로 돌아간다", async () => {
    mockGetAuthUserFromSession.mockResolvedValue(null);

    const response = await proxy(new NextRequest("https://preview.example.com/admin/posts"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://preview.example.com/handler/sign-in?after=%2Fadmin%2Fposts"
    );
  });

  it("허용 member는 공개 페이지를 통과하지만 admin route는 제한한다", async () => {
    mockGetAuthUserFromSession.mockResolvedValue({
      id: "firebase-member",
      primaryEmail: "tester@byungskerlog.com",
      primaryEmailVerified: true,
    });

    const response = await proxy(new NextRequest("https://preview.example.com/admin/drafts"));

    expect(response.headers.get("location")).toBe("https://preview.example.com/unauthorized");
  });

  it("allowlist 외 사용자는 공개 route에서 unauthorized로 이동한다", async () => {
    mockGetAuthUserFromSession.mockResolvedValue({
      id: "firebase-outsider",
      primaryEmail: "outside@example.com",
      primaryEmailVerified: true,
    });

    const response = await proxy(new NextRequest("https://preview.example.com/"));

    expect(response.headers.get("location")).toBe("https://preview.example.com/unauthorized");
  });

  it("API route 인증은 각 API handler에 맡긴다", async () => {
    const response = await proxy(new NextRequest("https://preview.example.com/api/posts"));

    expect(response.status).toBe(200);
    expect(mockGetAuthUserFromSession).not.toHaveBeenCalled();
  });
});
