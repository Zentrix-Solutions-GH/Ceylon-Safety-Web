"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Dialog, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { t } from "@/messages/en";
import { publishVideoAction, setVideoStatusAction } from "@/lib/videos/actions/videoActions";
import VideoError from "@/components/admin/VideoError";
import type { VideoStatus, VideoStatusAction } from "@/types/video";

interface Props {
  videoId: string;
  status: VideoStatus | "scheduled";
  updatedAt: string;
  articleCount: number | null;
  onChanged: (updatedAt: string) => void;
  /** The video was deleted but this page stays open (the cache purge failed). */
  onDeleted: () => void;
  disabled?: boolean;
  /** Shared with the edit form: `acquire` returns false while another request runs. */
  busy: boolean;
  acquire: () => boolean;
  release: () => void;
  /** Both run in the parent's transition, which keeps the lock until the data arrives. */
  refresh: () => void;
  leaveToList: () => void;
}

const BUTTON_CLASS = "rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50";

function usage(count: number | null): string | null {
  if (count === null) return t("admin.videos.used_in_unknown");
  if (count === 0) return null;
  if (count === 1) return t("admin.videos.used_in_one");
  return t("admin.videos.used_in_many", { count: String(count) });
}

export default function VideoStatusActions({
  videoId,
  status,
  updatedAt,
  articleCount,
  onChanged,
  onDeleted,
  disabled = false,
  busy,
  acquire,
  release,
  refresh,
  leaveToList,
}: Props) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: VideoStatusAction) {
    if (!acquire()) return;
    setError(null);
    try {
      const result =
        action === "publish"
          ? await publishVideoAction({ id: videoId, updatedAt })
          : await setVideoStatusAction({ id: videoId, action, updatedAt });

      if (result.ok) {
        if (action === "delete") {
          leaveToList();
          return;
        }
        onChanged(result.video.updatedAt);
        refresh();
        return;
      }

      if (result.code === "not_allowed") {
        router.push("/admin");
        return;
      }
      setError(result.code);
      // A deleted video would refresh into a 404 and hide the warning.
      if (result.code === "purge_failed" && action === "delete") onDeleted();
      else if (result.code !== "mfa_required" && result.code !== "reauth_required") refresh();
    } catch {
      setError("unknown");
      refresh();
    } finally {
      release();
    }
  }

  const change =
    status === "draft" ? "publish" : status === "hidden" ? "unhide" : ("hide" as const);
  const off = disabled || busy;
  const usageLine = usage(articleCount);

  return (
    <div className="space-y-2">
      <div role="group" aria-label={t("admin.videos.actions_label")} className="flex gap-3">
        <button type="button" disabled={off} onClick={() => run(change)} className={BUTTON_CLASS}>
          {t(`admin.videos.${change}`)}
        </button>

        <Dialog open={confirming} onOpenChange={setConfirming}>
          <DialogTrigger asChild>
            <button type="button" disabled={off} className={`${BUTTON_CLASS} text-destructive`}>
              {t("admin.videos.delete")}
            </button>
          </DialogTrigger>
          <DialogPortal>
            <DialogOverlay />
            {/* The primitive, not ui/DialogContent: that one has a close label outside messages/en. */}
            <DialogPrimitive.Content
              aria-modal="true"
              className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-lg bg-background p-6 shadow-lg"
            >
              <DialogTitle>{t("admin.videos.delete_title")}</DialogTitle>
              <DialogPrimitive.Description asChild>
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p>{t("admin.videos.delete_body")}</p>
                  {usageLine && <p className="font-medium text-foreground">{usageLine}</p>}
                </div>
              </DialogPrimitive.Description>
              <div className="flex justify-end gap-2">
                <DialogPrimitive.Close className={BUTTON_CLASS}>
                  {t("admin.videos.delete_cancel")}
                </DialogPrimitive.Close>
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    void run("delete");
                  }}
                  className="rounded-md bg-destructive px-4 py-2 text-sm font-medium text-destructive-foreground"
                >
                  {t("admin.videos.delete_confirm")}
                </button>
              </div>
            </DialogPrimitive.Content>
          </DialogPortal>
        </Dialog>
      </div>

      {error && <VideoError code={error} />}
    </div>
  );
}
