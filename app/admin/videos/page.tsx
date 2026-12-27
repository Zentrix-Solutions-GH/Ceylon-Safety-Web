import { redirect } from "next/navigation";
import type { Metadata } from "next";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { listAdminVideos } from "@/lib/videos/actions/listAdminVideos";
import { listCategories } from "@/lib/articles/listCategories";
import { listAdminVideosSchema } from "@/lib/validation/video";
import { t } from "@/messages/en";
import VideosPageClient, { type VideoFilterStatus } from "./VideosPageClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

type Param = string | string[] | undefined;
type SearchParams = { status?: Param; category?: Param; search?: Param; deleted?: Param; page?: Param };

/** A repeated parameter arrives as an array; the first value counts. */
const first = (value: Param) => (Array.isArray(value) ? value[0] : value);

const STATUSES = ["draft", "scheduled", "published", "hidden"] as const;

export default async function AdminVideosPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const raw = await searchParams;
  const params = {
    status: first(raw.status),
    category: first(raw.category),
    search: first(raw.search),
    deleted: first(raw.deleted),
    page: first(raw.page),
  };

  // Anything the data layer would refuse is dropped here, so a typed URL still lists videos.
  const status = STATUSES.find((s) => s === params.status);
  const categoryId = listAdminVideosSchema.shape.categoryId.safeParse(params.category).data;
  const search = params.search?.trim().slice(0, 100) || undefined;
  const deleted = params.deleted === "1";
  const rawPage = Number(params.page);
  const page = Number.isSafeInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const [result, categories] = await Promise.all([
    listAdminVideos({ status, categoryId, search, deleted, page }),
    listCategories({ appliesTo: "video" }),
  ]);

  if (!result.ok) {
    if (result.code === "not_allowed") redirect("/admin");
    return (
      <AdminLoadError
        heading={t("admin.videos.page_title")}
        code={result.code}
        genericMessage={t("admin.videos.load_error")}
        retryHref="/admin/videos"
      />
    );
  }

  return (
    <VideosPageClient
      videos={result.videos}
      hasMore={result.hasMore}
      currentPage={page}
      categories={categories}
      initialStatus={(status ?? "") as VideoFilterStatus}
      initialCategory={categoryId ?? ""}
      initialSearch={search ?? ""}
      showDeleted={deleted}
    />
  );
}
