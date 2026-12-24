import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveVisitorId, setVisitorIdCookie } from "@/lib/analytics/visitor-identity";
import { API_RATE_LIMITS } from "@/lib/api/security-policy";
import { checkRequestRateLimit, rateLimitExceededResponse, setRateLimitHeaders } from "@/lib/rate-limit";
import { getAdminFirestore, isFirestoreAnalyticsEnabled, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestorePublishedPostIdBySlug } from "@/lib/firebase/firestore-content";
import { recordFirestorePostView } from "@/lib/firebase/firestore-analytics";

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const rateLimit = checkRequestRateLimit(request, "analytics:views", API_RATE_LIMITS.views.limit);
  if (!rateLimit.allowed) {
    return rateLimitExceededResponse(rateLimit, API_RATE_LIMITS.views.limit);
  }

  try {
    const { slug } = await params;

    // Find post by slug
    const postId = isFirestoreContentBackendEnabled()
      ? await getFirestorePublishedPostIdBySlug(getAdminFirestore(), slug)
      : (await prisma.post.findUnique({ where: { slug }, select: { id: true } }))?.id;

    if (!postId) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }

    // Get IP address and user agent
    const ipAddress = request.headers.get("x-forwarded-for") || request.headers.get("x-real-ip") || "unknown";
    const userAgent = request.headers.get("user-agent") || "unknown";
    const { visitorId, cookieValue } = resolveVisitorId(request);

    // Record view
    if (isFirestoreAnalyticsEnabled()) {
      await recordFirestorePostView(getAdminFirestore(), {
        postId,
        visitorId,
        ipAddress,
        userAgent,
      });
    } else {
      await prisma.postView.create({
        data: {
          postId,
          visitorId,
          ipAddress,
          userAgent,
        },
      });
    }

    // Views are recorded immediately. The home ranking has its own one-hour
    // cache lifetime; a view does not change the published content lists.
    const response = NextResponse.json({ success: true }, { status: 201 });
    setRateLimitHeaders(response, rateLimit, API_RATE_LIMITS.views.limit);
    setVisitorIdCookie(response, cookieValue);
    return response;
  } catch (error) {
    console.error("Error recording view:", error);
    return NextResponse.json({ error: "Failed to record view" }, { status: 500 });
  }
}
