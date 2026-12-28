import { NextResponse } from "next/server";
import { createYes24BooksRequest } from "@/lib/books/yes24/provider";
import { createBookSearchResponse } from "@/lib/books/yes24/response";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function GET(request: Request): Promise<NextResponse> {
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query) return NextResponse.json({ error: "Search query is required" }, { status: 400 });

  const apiKey = process.env.YES24_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "YES24 API key not configured" }, { status: 500 });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10_000);

  try {
    const providerRequest = createYes24BooksRequest(apiKey, query, 10);
    const response = await fetch(providerRequest, { signal: controller.signal });

    if (!response.ok) return NextResponse.json({ error: "Failed to fetch from YES24 API" }, { status: 502 });

    const payload: unknown = await response.json();
    const envelope = asRecord(payload);
    const data = asRecord(envelope.data);
    if (envelope.success !== true || !Array.isArray(data.items)) {
      const errorCode = envelope.errorCode;
      const safeErrorCode =
        typeof errorCode === "string" ? errorCode.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 32) : "unknown";
      console.error(`[yes24-books] provider response invalid; code=${safeErrorCode}`);
      return NextResponse.json({ error: "Invalid YES24 API response" }, { status: 502 });
    }

    return NextResponse.json(createBookSearchResponse(data.items), {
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
