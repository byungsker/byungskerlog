import { siteConfig } from "@/lib/site-config";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { getFirestoreFeedPosts } from "@/lib/firebase/firestore-content";

const siteUrl = siteConfig.url;

export async function GET() {
  let posts: {
    slug: string;
    title: string;
    excerpt: string | null;
    createdAt: Date;
    type: "LONG" | "SHORT";
    tags: string[];
  }[] = [];

  try {
    posts = await getFirestoreFeedPosts(getAdminFirestore());
  } catch {
    /* intentionally empty - posts defaults to [] */
  }

  const rssItems = posts
    .map((post) => {
      const pubDate = new Date(post.createdAt).toUTCString();
      const categories = post.tags.map((tag) => `<category>${escapeXml(tag)}</category>`).join("\n        ");
      const postPath = post.type === "SHORT" ? "short" : "posts";

      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${siteUrl}/${postPath}/${post.slug}</link>
      <guid isPermaLink="true">${siteUrl}/${postPath}/${post.slug}</guid>
      <description>${escapeXml(post.excerpt || "")}</description>
      <pubDate>${pubDate}</pubDate>
      ${categories}
    </item>`;
    })
    .join("\n");

  const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>병스커로그 (Byungskerlog)</title>
    <link>${siteUrl}</link>
    <description>프로덕트 엔지니어 (Product Engineer) 병스커의 개발 블로그</description>
    <language>ko</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${siteUrl}/feed.xml" rel="self" type="application/rss+xml"/>
    <image>
      <url>${siteUrl}/logo-byungsker.png</url>
      <title>병스커로그 (Byungskerlog)</title>
      <link>${siteUrl}</link>
    </image>
${rssItems}
  </channel>
</rss>`;

  return new Response(rss, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
    },
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
