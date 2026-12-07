import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlogAuthProvider, StackClientContent } from "@/components/common/BlogAuthProvider";
import { ThemeProvider } from "@/components/common/ThemeProvider";
import { ADMIN_EMAILS, useCanShowAds } from "@/lib/client-auth";

const useStackUser = vi.hoisted(() => vi.fn<() => { primaryEmail: string } | null>());

vi.mock("@stackframe/stack", () => ({
  useUser: useStackUser,
}));

vi.mock("@/stack/client", () => ({
  stackClientApp: {},
}));

function PublicPage({ authEnabled }: { authEnabled: boolean }) {
  return (
    <BlogAuthProvider enabled={authEnabled}>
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
    useStackUser.mockReset();
    useStackUser.mockReturnValue(null);
    localStorage.setItem("theme", "light");
  });

  afterEach(() => {
    localStorage.removeItem("theme");
  });

  it.each([true, false])("인증 설정이 %s일 때 서버 HTML에 제목과 본문을 포함한다", (authEnabled) => {
    const html = renderToString(<PublicPage authEnabled={authEnabled} />);

    expect(html).toContain("<h1>공개 글 제목</h1><p>공개 글 본문</p>");
    expect(html).toContain(authEnabled ? "표시 안 함" : "표시 가능");
    expect(useStackUser).not.toHaveBeenCalled();
  });

  it("인증 화면의 클라이언트 컴포넌트는 브라우저에서 렌더링한다", () => {
    const authContent = <StackClientContent><h1>로그인</h1></StackClientContent>;

    expect(renderToString(authContent)).toBe("");
    render(authContent);

    expect(screen.getByRole("heading", { name: "로그인" })).toBeInTheDocument();
  });

  it.each([
    { user: null, eligibility: "표시 가능" },
    { user: { primaryEmail: ADMIN_EMAILS[0] }, eligibility: "표시 안 함" },
  ])("브라우저에서 확인한 로그인 상태로 광고 표시 여부를 결정한다", async ({ user, eligibility }) => {
    useStackUser.mockReturnValue(user);
    render(<PublicPage authEnabled />);

    expect(await screen.findByText(eligibility)).toBeInTheDocument();
    expect(useStackUser).toHaveBeenCalled();
  });
});
