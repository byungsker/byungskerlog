import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGetAdminAuth, mockGetAuthUser } = vi.hoisted(() => ({
  mockGetAdminAuth: vi.fn(),
  mockGetAuthUser: vi.fn(),
}));

vi.mock("@/lib/firebase/admin", () => ({ getAdminAuth: mockGetAdminAuth }));
vi.mock("@/lib/auth", () => ({
  FIREBASE_SESSION_COOKIE: "byungskerlog_session",
  FIREBASE_SESSION_DURATION_MS: 432_000_000,
  getAuthUser: mockGetAuthUser,
}));

import { DELETE, GET, POST } from "@/app/api/auth/session/route";

const mockVerifyIdToken = vi.fn();
const mockCreateSessionCookie = vi.fn();

function request(path: string, method = "GET", body?: object, origin = "http://localhost:3000") {
  return new NextRequest(new URL(path, "http://localhost:3000"), {
    method,
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(origin && { Origin: origin }),
    },
    ...(body && { body: JSON.stringify(body) }),
  });
}

describe("Firebase session cookie API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminAuth.mockReturnValue({ verifyIdToken: mockVerifyIdToken, createSessionCookie: mockCreateSessionCookie });
    mockGetAuthUser.mockResolvedValue({
      id: "firebase-user",
      primaryEmail: "extreme0728@gmail.com",
      primaryEmailVerified: true,
    });
  });

  it("최근 검증된 Firebase token을 httpOnly session cookie로 교환한다", async () => {
    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-user",
      email: "extreme0728@gmail.com",
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1_000),
    });
    mockCreateSessionCookie.mockResolvedValue("signed-session-cookie");

    const response = await POST(request("/api/auth/session", "POST", { idToken: "firebase-id-token" }));

    expect(response.status).toBe(200);
    expect(response.cookies.get("byungskerlog_session")?.value).toBe("signed-session-cookie");
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(mockVerifyIdToken).toHaveBeenCalledWith("firebase-id-token", true);
    expect(mockCreateSessionCookie).toHaveBeenCalledWith("firebase-id-token", { expiresIn: 432_000_000 });
  });

  it("오래된 sign-in이나 cross-origin request는 session을 만들지 않는다", async () => {
    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-user",
      email: "extreme0728@gmail.com",
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1_000) - 301,
    });
    const staleResponse = await POST(request("/api/auth/session", "POST", { idToken: "old-token" }));
    expect(staleResponse.status).toBe(401);

    const crossOriginResponse = await POST(
      request("/api/auth/session", "POST", { idToken: "id-token" }, "https://attacker.example")
    );
    expect(crossOriginResponse.status).toBe(403);
    expect(mockCreateSessionCookie).not.toHaveBeenCalled();
  });

  it("App Hosting proxy를 거친 same-origin browser request는 session을 발급한다", async () => {
    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-user",
      email: "extreme0728@gmail.com",
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1_000),
    });
    mockCreateSessionCookie.mockResolvedValue("signed-session-cookie");

    const proxyRequest = new NextRequest(new URL("/api/auth/session", "https://internal.run.app"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://byungskerlog-staging--byungskerlog-sql-connect-poc.asia-east1.hosted.app",
        "Sec-Fetch-Site": "same-origin",
      },
      body: JSON.stringify({ idToken: "firebase-id-token" }),
    });

    const response = await POST(proxyRequest);

    expect(response.status).toBe(200);
    expect(response.cookies.get("byungskerlog_session")?.value).toBe("signed-session-cookie");
  });

  it("verified email allowlist 밖의 계정에는 session을 발급하지 않는다", async () => {
    mockVerifyIdToken.mockResolvedValue({
      uid: "firebase-outsider",
      email: "outside@example.com",
      email_verified: true,
      auth_time: Math.floor(Date.now() / 1_000),
    });

    const response = await POST(request("/api/auth/session", "POST", { idToken: "outside-token" }));

    expect(response.status).toBe(403);
    expect(mockCreateSessionCookie).not.toHaveBeenCalled();
  });

  it("현재 session user를 반환하고 logout 요청은 cookie를 삭제한다", async () => {
    const sessionResponse = await GET();
    expect(sessionResponse.status).toBe(200);
    await expect(sessionResponse.json()).resolves.toMatchObject({ user: { id: "firebase-user" } });

    const logoutResponse = await DELETE(request("/api/auth/session", "DELETE", undefined));
    expect(logoutResponse.status).toBe(200);
    expect(logoutResponse.cookies.get("byungskerlog_session")?.value).toBe("");
  });
});
