import { redirect } from "next/navigation";
import type { Metadata } from "next";
import AdminLoadError from "@/components/admin/AdminLoadError";
import VideoForm from "@/components/admin/VideoForm";
import { requireStaff } from "@/lib/auth/server";
import { listCategories } from "@/lib/articles/listCategories";
import { t } from "@/messages/en";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function NewVideoPage() {
  const auth = await requireStaff("videos.*");
  if (!auth.ok) {
    if (auth.code === "not_allowed") redirect("/admin");
    return (
      <AdminLoadError
        heading={t("admin.videos.new_title")}
        code={auth.code}
        genericMessage={t("admin.videos.error_unknown")}
        retryHref="/admin/videos/new"
      />
    );
  }

  const categories = await listCategories({ appliesTo: "video" });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("admin.videos.new_title")}</h1>
      <VideoForm categories={categories} />
    </div>
  );
}
