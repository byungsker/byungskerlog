import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../../app/api/books/search/route";

const fetchMock = vi.fn();
let originalApiKey: string | undefined;

function request(path: string): Request {
  return new Request(new URL(path, "http://localhost:3000"));
}

describe("YES24 책 검색 API", () => {
  beforeEach(() => {
    originalApiKey = process.env.YES24_API_KEY;
    process.env.YES24_API_KEY = "test-yes24-key";
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalApiKey === undefined) delete process.env.YES24_API_KEY;
    else process.env.YES24_API_KEY = originalApiKey;
  });

  it("검색어가 없으면 요청을 보내지 않고 400을 반환한다", async () => {
    const response = await GET(request("/api/books/search?q=%20%20"));

    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("BookGolas와 동일한 YES24 요청 및 응답 계약을 사용한다", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            totalCount: 42,
            items: [
              {
                title: "테스트 도서",
                author: "테스트 저자",
                goodsType: "국내도서",
                publisher: "테스트 출판사",
                shopPrice: 18000,
                salePrice: 16200,
                isbn10: "1234567890",
                isbn13: "9781234567890",
                cover: "https://image.yes24.com/goods/12345678/L",
                link: "https://www.yes24.com/product/goods/12345678",
                pages: 320,
                contentDetail: { bookIntroduction: "도서 소개" },
              },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await GET(request("/api/books/search?q=%ED%85%8C%EC%8A%A4%ED%8A%B8"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=3600, s-maxage=3600");
    await expect(response.json()).resolves.toEqual({
      item: [
        {
          title: "테스트 도서",
          author: "테스트 저자",
          cover: "https://image.yes24.com/goods/12345678/L",
          isbn: "1234567890",
          isbn13: "9781234567890",
          publisher: "테스트 출판사",
          categoryName: "국내도서",
          link: "https://www.yes24.com/product/goods/12345678",
          description: "도서 소개",
          priceStandard: 18000,
          priceSales: 16200,
          subInfo: { itemPage: 320 },
        },
      ],
      books: [
        {
          title: "테스트 도서",
          author: "테스트 저자",
          isbn: "9781234567890",
          cover: "https://image.yes24.com/goods/12345678/L",
          publisher: "테스트 출판사",
          genre: "국내도서",
          link: "https://www.yes24.com/product/goods/12345678",
          totalPages: 320,
          price: 16200,
          description: "도서 소개",
        },
      ],
    });

    const [input] = fetchMock.mock.calls[0] as [Request, RequestInit];
    const url = new URL(input.url);
    expect(url.origin).toBe("https://apis.yes24.com");
    expect(url.pathname).toBe("/v1/goods/itemList");
    expect(url.searchParams.get("query")).toBe("테스트");
    expect(url.searchParams.get("category")).toBe("BOOK");
    expect(url.searchParams.get("sort")).toBe("RELATION");
    expect(url.searchParams.get("page")).toBe("1");
    expect(url.searchParams.get("pageSize")).toBe("10");
    expect(url.searchParams.get("detail")).toBe("Y");
    expect(input.url).not.toContain("test-yes24-key");
    expect(input.headers.get("Accept")).toBe("application/json");
    expect(input.headers.get("X-Api-Key")).toBe("test-yes24-key");
  });

  it("YES24 키가 없으면 검색을 실행하지 않는다", async () => {
    delete process.env.YES24_API_KEY;

    const response = await GET(request("/api/books/search?q=test"));

    expect(response.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("YES24 오류를 upstream 오류로 변환한다", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));

    const response = await GET(request("/api/books/search?q=test"));

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: "Failed to fetch from YES24 API" });
  });
});
