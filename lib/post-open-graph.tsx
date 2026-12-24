import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { prisma } from "@/lib/prisma";
import { getAdminFirestore, isFirestoreContentBackendEnabled } from "@/lib/firebase/admin";
import { getFirestorePostOpenGraphData } from "@/lib/firebase/firestore-content";
import { POST_OG_SIZE } from "@/lib/post-open-graph-url";

export async function getPostOpenGraphImage(slug: string, type: "LONG" | "SHORT") {
  const decodedSlug = decodeURIComponent(slug);
  const post = await (
    isFirestoreContentBackendEnabled()
      ? getFirestorePostOpenGraphData(getAdminFirestore(), decodedSlug, type)
      : prisma.post.findFirst({
          where: {
            published: true,
            type,
            OR: [{ slug: decodedSlug }, { subSlug: decodedSlug }],
          },
          select: { title: true, thumbnail: true },
        })
  ).catch(() => null);

  if (!post?.thumbnail) {
    // Existing share URLs still return PNG bytes, without an extra fetch or image render.
    const logo = await readFile(join(process.cwd(), "public", "img-og-logo.png"));
    return new Response(new Uint8Array(logo), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=0, must-revalidate",
      },
    });
  }

  const { width, height } = POST_OG_SIZE;
  return new ImageResponse(
    <div style={{ height: "100%", width: "100%", display: "flex", position: "relative" }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders this to PNG, not browser HTML. */}
      <img
        src={post.thumbnail}
        alt={post.title}
        width={width}
        height={height}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    </div>,
    POST_OG_SIZE
  );
}
