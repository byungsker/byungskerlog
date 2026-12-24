import { describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { revalidatePath } from "next/cache";
import { invalidateDetailChanges } from "@/lib/detail-cache";

describe("Firestore 기반 상세 글 캐시 무효화", () => {
  it("전체 collection을 읽지 않고 전달받은 slug와 동적 상세 route를 무효화한다", () => {
    const paths = vi.mocked(revalidatePath);

    invalidateDetailChanges(["old-alias", "new-slug", null]);

    expect(paths).toHaveBeenCalledWith("/posts/old-alias");
    expect(paths).toHaveBeenCalledWith("/short/old-alias");
    expect(paths).toHaveBeenCalledWith("/posts/new-slug");
    expect(paths).toHaveBeenCalledWith("/short/new-slug");
    expect(paths).toHaveBeenCalledWith("/posts/[slug]", "page");
    expect(paths).toHaveBeenCalledWith("/short/[slug]", "page");
  });
});
