import { NextResponse } from "next/server";

interface BookResult {
  title: string;
  author: string;
  isbn: string;
  coverImage: string;
  publisher: string;
  publishDate: string;
  description: string;
}

interface SearchResponse {
  results: BookResult[];
  total: number;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asCount(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.trunc(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return fallback;
}

function normalizeBook(value: unknown): BookResult | null {
  const item = asRecord(value);
  const title = asString(item.title);
  if (!title) return null;

  const contentDetail = asRecord(item.contentDetail);
  return {
    title,
    author: asString(item.author) ?? "",
    isbn: asString(item.isbn13) ?? asString(item.isbn10) ?? "",
    coverImage: asString(item.cover) ?? "",
    publisher: asString(item.publisher) ?? "",
    publishDate: asString(item.publishDate) ?? "",
    description: asString(contentDetail.bookIntroduction) ?? asString(item.description) ?? "",
  };
}

export async function GET(request: Request): Promise<NextResponse> {
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query) return NextResponse.json({ error: "Search query is required" }, { status: 400 });

  const apiKey = process.env.YES24_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "YES24 API key not configured" }, { status: 500 });

  const url = new URL("https://apis.yes24.com/v1/goods/itemList");
  url.searchParams.set("query", query);
  url.searchParams.set("category", "BOOK");
  url.searchParams.set("sort", "RELATION");
  url.searchParams.set("page", "1");
  url.searchParams.set("pageSize", "10");
  url.searchParams.set("detail", "Y");

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "X-Api-Key": apiKey,
      },
      signal: controller.signal,
    });

    if (!response.ok) return NextResponse.json({ error: "Failed to fetch from YES24 API" }, { status: 502 });

    const payload: unknown = await response.json();
    const envelope = asRecord(payload);
    const data = asRecord(envelope.data);
    if (envelope.success !== true || !Array.isArray(data.items)) {
      return NextResponse.json({ error: "Invalid YES24 API response" }, { status: 502 });
    }

    const results = data.items.map(normalizeBook).filter((book): book is BookResult => book !== null);
    const result: SearchResponse = {
      results,
      total: asCount(data.totalCount, results.length),
    };

    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return NextResponse.json({ error: "Request timeout" }, { status: 504 });
    }
    console.error("Book search failed");
    return NextResponse.json({ error: "Failed to search books" }, { status: 502 });
  } finally {
    clearTimeout(timeoutId);
  }
}
