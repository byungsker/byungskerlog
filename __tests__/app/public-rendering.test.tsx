import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlogAuthProvider, FirebaseClientContent } from "@/components/common/BlogAuthProvider";
import { ThemeProvider } from "@/components/common/ThemeProvider";
import { ADMIN_EMAILS, useCanShowAds } from "@/lib/client-auth";

const mockFetch = vi.fn();

function PublicPage() {
  return (
    <BlogAuthProvider>
      <ThemeProvider>
        <main>
          <h1>공개 글 제목</h1>
          <p>공개 글 본문</p>
          <AdEligibility />
        </main>
      </ThemeProvider>
    </BlogAuthProvider>
  );
}

function AdEligibility() {
  const canShowAds = useCanShowAds();
  return <output aria-label="광고 표시 여부">{canShowAds ? "표시 가능" : "표시 안 함"}</output>;
}

describe("공개 페이지 서버 렌더링", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({ ok: false, status: 401 });
    vi.stubGlobal("fetch", mockFetch);
    localStorage.setItem("theme", "light");
  });

  afterEach(() => {
    localStorage.removeItem("theme");
    vi.unstubAllGlobals();
  });

  it("서버 HTML에 공개 글 제목과 본문을 포함한다", () => {
    const html = renderToString(<PublicPage />);

    expect(html).toContain("<h1>공개 글 제목</h1><p>공개 글 본문</p>");
  });

  it("인증 화면의 client component는 브라우저에서 렌더링한다", () => {
    const authContent = (
      <FirebaseClientContent>
        <h1>로그인</h1>
      </FirebaseClientContent>
    );

    expect(renderToString(authContent)).toBe("");
    render(authContent);

    expect(screen.getByRole("heading", { name: "로그인" })).toBeInTheDocument();
  });

  it.each([
    { user: null, eligibility: "표시 가능" },
    {
      user: { id: "admin-id", primaryEmail: ADMIN_EMAILS[0], primaryEmailVerified: true },
      eligibility: "표시 안 함",
    },
  ])("session API의 로그인 상태로 광고 표시 여부를 결정한다", async ({ user, eligibility }) => {
    mockFetch.mockResolvedValue({ ok: Boolean(user), json: async () => ({ user }) });
    render(<PublicPage />);

    expect(await screen.findByText(eligibility)).toBeInTheDocument();
    expect(mockFetch).toHaveBeenCalledWith("/api/auth/session", { cache: "no-store" });
  });
});
