import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StructuredData } from "@/components/seo/StructuredData";
import { siteConfig } from "@/lib/site-config";

describe("구조화 데이터", () => {
  it("블로그의 공식 도메인과 한글 사이트 이름을 제공한다", () => {
    const markup = renderToStaticMarkup(<StructuredData type="blog" />);
    const json = markup.match(/<script[^>]*>(.*)<\/script>/)?.[1];

    expect(json).toBeDefined();

    const structuredData = JSON.parse(json ?? "{}");
    const serialized = JSON.stringify(structuredData);

    expect(structuredData["@graph"]).toContainEqual(
      expect.objectContaining({
        "@type": "WebSite",
        name: "병스커로그",
        alternateName: ["Byungsker Log", "byungskerlog"],
        url: siteConfig.url,
      })
    );
    expect(serialized).not.toContain("https://byungskerlog.vercel.app");
  });

  it("사용자 제공 데이터가 script 태그를 종료하지 못하도록 이스케이프한다", () => {
    const markup = renderToStaticMarkup(
      <StructuredData
        type="article"
        data={{
          slug: "unsafe",
          title: "</script><script>alert('xss')</script>",
          description: "검증",
        }}
      />
    );
    const json = markup.match(/<script[^>]*>(.*)<\/script>/)?.[1];

    expect(markup).not.toContain("</script><script>");
    expect(json).toContain("\\u003c/script>");
    expect(JSON.parse(json ?? "{}")["@graph"]).toContainEqual(
      expect.objectContaining({
        "@type": "BlogPosting",
        headline: expect.stringContaining("</script>"),
      })
    );
  });
});
