import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import AdminLoadError from "@/components/admin/AdminLoadError";
import VideoEditor from "@/components/admin/VideoEditor";
import { getVideoForEdit } from "@/lib/videos/actions/getVideoForEdit";
import { listCategories } from "@/lib/articles/listCategories";
import { t } from "@/messages/en";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ thumbnail?: string | string[] }>;
}

export default async function EditVideoPage({ params, searchParams }: Props) {
  const [{ id }, { thumbnail }] = await Promise.all([params, searchParams]);

  const [result, categories] = await Promise.all([
    getVideoForEdit(id),
    listCategories({ appliesTo: "video" }),
  ]);

  if (!result.ok) {
    if (result.code === "not_allowed") redirect("/admin");
    if (result.code === "not_found") notFound();
    return (
      <AdminLoadError
        heading={t("admin.videos.edit_title")}
        code={result.code}
        genericMessage={t("admin.videos.error_unknown")}
        retryHref={`/admin/videos/${encodeURIComponent(id)}/edit`}
      />
    );
  }

  return (
    <VideoEditor
      key={result.video.id}
      video={result.video}
      articleCount={result.articleCount}
      categories={categories}
      thumbnailMissing={[thumbnail].flat()[0] === "missing"}
    />
  );
}
