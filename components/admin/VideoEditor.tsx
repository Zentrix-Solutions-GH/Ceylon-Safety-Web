"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { t } from "@/messages/en";
import ArticleStatusBadge from "@/components/admin/ArticleStatusBadge";
import VideoForm from "@/components/admin/VideoForm";
import VideoStatusActions from "@/components/admin/VideoStatusActions";
import type { Category } from "@/types/article";
import type { Video, VideoStatus } from "@/types/video";

interface Props {
  video: Video & { computedStatus: VideoStatus | "scheduled" };
  articleCount: number | null;
  categories: Category[];
  thumbnailMissing: boolean;
}

/** Edit screen: the form and the status actions share one version stamp. */
export default function VideoEditor({ video, articleCount, categories, thumbnailMissing }: Props) {
  const [updatedAt, setUpdatedAt] = useState(video.updatedAt);
  const [seenVersion, setSeenVersion] = useState(video.updatedAt);
  const [deleted, setDeleted] = useState(false);
  const [customSaved, setCustomSaved] = useState(false);

  const router = useRouter();

  // Save and the status buttons send the same version, so only one may run at a time.
  // The ref stops a second click in the same tick, before the buttons re-render disabled.
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  // A navigation started by either one keeps the lock until the new data has arrived.
  const [navigating, startNavigation] = useTransition();
  const locked = busy || navigating;

  function acquire(): boolean {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    return true;
  }

  function release() {
    running.current = false;
    setBusy(false);
  }

  const refresh = () => startNavigation(() => router.refresh());
  const leaveToList = () => startNavigation(() => router.push("/admin/videos"));

  if (video.updatedAt !== seenVersion) {
    setSeenVersion(video.updatedAt);
    setUpdatedAt(video.updatedAt);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h1 className="text-2xl font-bold">{t("admin.videos.edit_title")}</h1>
        <ArticleStatusBadge status={video.computedStatus} />
      </div>

      {thumbnailMissing && !customSaved && video.thumbnailSource !== "custom" && (
        <p
          role="alert"
          className="rounded-md border border-yellow-200 bg-yellow-50 px-4 py-3 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-200"
        >
          {t("admin.videos.thumbnail_missing")}
        </p>
      )}

      <VideoStatusActions
        videoId={video.id}
        status={video.computedStatus}
        updatedAt={updatedAt}
        articleCount={articleCount}
        onChanged={setUpdatedAt}
        onDeleted={() => setDeleted(true)}
        disabled={deleted}
        busy={locked}
        acquire={acquire}
        release={release}
        refresh={refresh}
        leaveToList={leaveToList}
      />
      {deleted && (
        <Link href="/admin/videos" className="inline-block text-sm underline underline-offset-4">
          {t("admin.videos.cancel_link")}
        </Link>
      )}

      <VideoForm
        video={video}
        categories={categories}
        updatedAt={updatedAt}
        onSaved={(saved) => {
          setUpdatedAt(saved.updatedAt);
          if (saved.thumbnailSource === "custom") setCustomSaved(true);
        }}
        disabled={deleted}
        busy={locked}
        acquire={acquire}
        release={release}
        refresh={refresh}
      />
    </div>
  );
}
