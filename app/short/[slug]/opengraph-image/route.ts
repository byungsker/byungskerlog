import { getPostOpenGraphImage } from "@/lib/post-open-graph";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return getPostOpenGraphImage(slug, "SHORT");
}
