import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetAdminAuth, mockCookies } = vi.hoisted(() => ({
  mockGetAdminAuth: vi.fn(),
  mockCookies: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: mockCookies }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminAuth: mockGetAdminAuth }));

import { FIREBASE_SESSION_COOKIE, getAuthUser, getAuthUserFromSession, isAuthorizedAdmin } from "@/lib/auth";

describe("Firebase session 인증과 관리자 권한", () => {
  const mockVerifySessionCookie = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminAuth.mockReturnValue({ verifySessionCookie: mockVerifySessionCookie });
    mockCookies.mockResolvedValue({ get: vi.fn().mockReturnValue({ value: "signed-session" }) });
  });

  it("session cookie를 revocation 확인과 함께 검증하고 app user 형식으로 반환한다", async () => {
    mockVerifySessionCookie.mockResolvedValue({
      uid: "firebase-user-id",
      email: "ADMIN@BYUNGSKERLOG.COM",
      email_verified: true,
    });

    await expect(getAuthUser()).resolves.toEqual({
      id: "firebase-user-id",
      primaryEmail: "ADMIN@BYUNGSKERLOG.COM",
      primaryEmailVerified: true,
    });
    expect(mockCookies).toHaveBeenCalledOnce();
    expect(mockVerifySessionCookie).toHaveBeenCalledWith("signed-session", true);
    expect(FIREBASE_SESSION_COOKIE).toBe("byungskerlog_session");
  });

  it("session이 없거나 revoked/invalid이면 비로그인으로 처리한다", async () => {
    mockCookies.mockResolvedValue({ get: vi.fn().mockReturnValue(undefined) });
    await expect(getAuthUser()).resolves.toBeNull();
    expect(mockVerifySessionCookie).not.toHaveBeenCalled();

    mockVerifySessionCookie.mockRejectedValue(new Error("revoked"));
    await expect(getAuthUserFromSession("invalid-session")).resolves.toBeNull();
  });

  it("검증된 allowlist 관리자만 관리자 권한을 가진다", () => {
    expect(
      isAuthorizedAdmin({ id: "firebase-admin", primaryEmail: "EXTREME0728@GMAIL.COM", primaryEmailVerified: true })
    ).toBe(true);
    expect(
      isAuthorizedAdmin({ id: "other-id", primaryEmail: "extreme0728@gmail.com", primaryEmailVerified: false })
    ).toBe(false);
    expect(
      isAuthorizedAdmin({ id: "other-id", primaryEmail: "unknown@example.com", primaryEmailVerified: true })
    ).toBe(false);
  });
});
