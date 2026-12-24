import { NextRequest, NextResponse } from "next/server";
import { API_RATE_LIMITS } from "@/lib/api/security-policy";
import { checkRequestRateLimit, rateLimitExceededResponse, setRateLimitHeaders } from "@/lib/rate-limit";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestorePublishedPostIdBySlug } from "@/lib/firebase/firestore-content";
import { upsertFirestoreReadingSession } from "@/lib/firebase/firestore-analytics";

interface ReadingSessionBody {
  sessionId: string;
  maxScrollDepth: number;
  readingTime: number;
  completed: boolean;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const rateLimit = checkRequestRateLimit(request, "analytics:reading-session", API_RATE_LIMITS.readingSession.limit);
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(rateLimit, API_RATE_LIMITS.readingSession.limit);
  }

  try {
    const { slug } = await params;
    const body: ReadingSessionBody = await request.json();

    const { sessionId, maxScrollDepth, readingTime, completed } = body;

    if (!sessionId) {
      return NextResponse.json({ error: "sessionId is required" }, { status: 400 });
    }

    const postId = await getFirestorePublishedPostIdBySlug(getAdminFirestore(), slug, {
      includeSubSlug: true,
      type: "LONG",
    });

    if (!postId) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    const normalizedDepth = Math.min(100, Math.max(0, maxScrollDepth));
    const normalizedTime = Math.max(0, readingTime);

    await upsertFirestoreReadingSession(getAdminFirestore(), {
      postId,
      sessionId,
      maxScrollDepth: normalizedDepth,
      readingTime: normalizedTime,
      completed,
    });

    const response = NextResponse.json({ success: true }, { status: 200 });
    setRateLimitHeaders(response, rateLimit, API_RATE_LIMITS.readingSession.limit);
    return response;
  } catch (error) {
    console.error("Error recording reading session:", error);
    return NextResponse.json({ error: "Failed to record reading session" }, { status: 500 });
  }
}
