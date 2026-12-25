"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { t } from "@/messages/en";
import { useMediaUpload } from "@/hooks/useMediaUpload";
import { resizeImage } from "@/lib/content/image-resize";
import { parseYouTubeInput } from "@/lib/content/youtube";
import { addVideoAction, updateVideoAction } from "@/lib/videos/actions/videoActions";
import VideoError from "@/components/admin/VideoError";
import VideoThumbnail from "@/components/admin/VideoThumbnail";
import type { Category } from "@/types/article";
import type { Video } from "@/types/video";

interface Props {
  /** Absent when adding a new video. */
  video?: Video;
  categories: Category[];
  /** The version to send on save; owned by the parent so status actions share it. */
  updatedAt?: string;
  onSaved?: (video: Video) => void;
  disabled?: boolean;
  /** Edit screen only: shared with the status actions, so the two never run together. */
  busy?: boolean;
  acquire?: () => boolean;
  release?: () => void;
  refresh?: () => void;
}

type Field = "youtubeLink" | "title" | "description" | "categoryId";
type FieldErrors = Partial<Record<Field, string>>;

function valuesOf(video?: Video) {
  return {
    title: video?.title ?? "",
    description: video?.description ?? "",
    categoryId: video?.categoryId ?? "",
  };
}

const INPUT_CLASS = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";

export default function VideoForm({
  video,
  categories,
  updatedAt,
  onSaved,
  disabled = false,
  busy = false,
  acquire,
  release,
  refresh,
}: Props) {
  const router = useRouter();

  const [link, setLink] = useState(video ? `https://youtu.be/${video.youtubeId}` : "");
  const [values, setValues] = useState(() => valuesOf(video));
  // The saved values the current edits are based on.
  const [saved, setSaved] = useState(() => valuesOf(video));
  const [seenVersion, setSeenVersion] = useState(video?.updatedAt);

  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  const [mediaId, setMediaId] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [resizing, setResizing] = useState(false);
  const [resizeFailed, setResizeFailed] = useState(false);
  const [discarded, setDiscarded] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  // Bumped by each file pick and by discard, so that older runs do nothing.
  const pickRef = useRef(0);
  const uploadPickRef = useRef(0);

  const { status: uploadStatus, upload } = useMediaUpload({
    onSuccess: (id) => {
      if (uploadPickRef.current === pickRef.current) setMediaId(id);
    },
  });

  // A refresh brought a newer version: take it for untouched fields, keep the user's edits.
  if (video && video.updatedAt !== seenVersion) {
    const next = valuesOf(video);
    setSeenVersion(video.updatedAt);
    setSaved(next);
    setValues((current) => ({
      title: current.title === saved.title ? next.title : current.title,
      description: current.description === saved.description ? next.description : current.description,
      categoryId: current.categoryId === saved.categoryId ? next.categoryId : current.categoryId,
    }));
  }

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  // While a new file is resized, the hook status still belongs to the previous one.
  const uploadFailed =
    !discarded &&
    !resizing &&
    (resizeFailed || uploadStatus === "error" || uploadStatus === "upload_failed");
  const uploading =
    !discarded && (resizing || uploadStatus === "uploading" || uploadStatus === "pending");

  function setValue(field: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setJustSaved(false);
  }

  function linkError(value: string): string | undefined {
    return parseYouTubeInput(value) ? undefined : t("admin.videos.error_link_invalid");
  }

  function validate(): FieldErrors {
    const found: FieldErrors = {};
    if (!video) found.youtubeLink = linkError(link);
    const title = values.title.trim();
    if (!title) found.title = t("admin.videos.error_title_required");
    else if (title.length > 200) found.title = t("admin.videos.error_title_long");
    if (values.description.trim().length > 2000) {
      found.description = t("admin.videos.error_description_long");
    }
    if (!values.categoryId) found.categoryId = t("admin.videos.error_category");
    return found;
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const pick = ++pickRef.current;
    setMediaId(null);
    setDiscarded(false);
    setResizeFailed(false);
    setResizing(true);
    setPreview(URL.createObjectURL(file));
    let variants: Awaited<ReturnType<typeof resizeImage>>;
    try {
      variants = await resizeImage(file);
    } catch {
      if (pick !== pickRef.current) return;
      setResizing(false);
      setResizeFailed(true);
      setPreview(null);
      return;
    }
    if (pick !== pickRef.current) return;
    setResizing(false);
    uploadPickRef.current = pick;
    await upload(variants); // reports its own failures through the hook status
  }

  function discardThumbnail() {
    pickRef.current += 1;
    setDiscarded(true);
    setResizing(false);
    setResizeFailed(false);
    setMediaId(null);
    setPreview(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function showFailure(code: string, field?: string) {
    if (code === "not_allowed") {
      router.push("/admin");
    } else if (code === "validation_failed" && field === "customThumbnailMediaId") {
      setFormError("thumbnail");
    } else if (code === "validation_failed" && field === "youtubeLink" && !video) {
      // The link already passed the browser check, so the server refused a duplicate.
      setErrors({ youtubeLink: t("admin.videos.error_duplicate") });
    } else if (code === "validation_failed" && field === "categoryId") {
      setErrors({ categoryId: t("admin.videos.error_category") });
    } else if (code === "validation_failed" && (field === "title" || field === "description")) {
      setErrors({ [field]: t("admin.videos.error_field") });
    } else {
      setFormError(code);
      if (code === "version_conflict") refresh?.();
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (inFlight.current || disabled || busy || uploading || uploadFailed) return;

    setFormError(null);
    setJustSaved(false);
    const found = validate();
    setErrors(found);
    const first = (Object.keys(found) as Field[]).find((key) => found[key]);
    if (first) {
      document.getElementById(`video-${first}`)?.focus();
      return;
    }

    const fields = {
      title: values.title.trim(),
      description: values.description.trim() || null,
      categoryId: values.categoryId,
      ...(mediaId ? { customThumbnailMediaId: mediaId } : {}),
    };

    if (acquire && !acquire()) return;
    inFlight.current = true;
    setSaving(true);
    let leaving = false;
    try {
      if (video) {
        const result = await updateVideoAction({
          id: video.id,
          updatedAt: updatedAt ?? video.updatedAt,
          ...fields,
        });
        if (!result.ok) {
          showFailure(result.code, result.field);
          return;
        }
        onSaved?.(result.video);
        setSaved(values);
        setMediaId(null);
        setJustSaved(true);
        refresh?.();
      } else {
        const result = await addVideoAction({ youtubeLink: link.trim(), ...fields });
        if (!result.ok) {
          showFailure(result.code, result.field);
          return;
        }
        leaving = true;
        const query = result.thumbnailWarning ? "?thumbnail=missing" : "";
        router.push(`/admin/videos/${result.video.id}/edit${query}`);
      }
    } catch {
      setFormError("unknown");
    } finally {
      // Stay locked while navigating away, so the video cannot be added twice.
      if (!leaving) {
        inFlight.current = false;
        setSaving(false);
        release?.();
      }
    }
  }

  function errorProps(field: Field) {
    return {
      "aria-invalid": !!errors[field],
      "aria-describedby": errors[field] ? `video-${field}-error` : undefined,
    };
  }

  function errorText(field: Field) {
    return (
      errors[field] && (
        <p id={`video-${field}-error`} role="alert" className="mt-1 text-xs text-destructive">
          {errors[field]}
        </p>
      )
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="max-w-2xl">
      <fieldset disabled={disabled} className="space-y-5">
        <div>
          <label htmlFor="video-youtubeLink" className="mb-1 block text-sm font-medium">
            {t("admin.videos.youtube_label")}
          </label>
          <input
            id="video-youtubeLink"
            type="text"
            value={link}
            readOnly={!!video}
            onChange={(e) => {
              setLink(e.target.value);
              setErrors((current) => ({ ...current, youtubeLink: undefined }));
            }}
            onBlur={() => {
              if (!video && link.trim()) {
                setErrors((current) => ({ ...current, youtubeLink: linkError(link) }));
              }
            }}
            {...errorProps("youtubeLink")}
            className={`${INPUT_CLASS} read-only:bg-muted`}
          />
          {!video && <p className="mt-1 text-xs text-muted-foreground">{t("admin.videos.youtube_hint")}</p>}
          {errorText("youtubeLink")}
        </div>

        <div>
          <label htmlFor="video-title" className="mb-1 block text-sm font-medium">
            {t("admin.videos.title_label")}
          </label>
          <input
            id="video-title"
            type="text"
            value={values.title}
            onChange={(e) => setValue("title", e.target.value)}
            {...errorProps("title")}
            className={INPUT_CLASS}
          />
          {errorText("title")}
        </div>

        <div>
          <label htmlFor="video-description" className="mb-1 block text-sm font-medium">
            {t("admin.videos.description_label")}
          </label>
          <textarea
            id="video-description"
            rows={3}
            value={values.description}
            onChange={(e) => setValue("description", e.target.value)}
            {...errorProps("description")}
            className={INPUT_CLASS}
          />
          {errorText("description")}
        </div>

        <div>
          <label htmlFor="video-categoryId" className="mb-1 block text-sm font-medium">
            {t("admin.videos.category_label")}
          </label>
          <select
            id="video-categoryId"
            value={values.categoryId}
            onChange={(e) => setValue("categoryId", e.target.value)}
            {...errorProps("categoryId")}
            className={INPUT_CLASS}
          >
            <option value="">{t("admin.videos.category_placeholder")}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
          {categories.length === 0 && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {t("admin.videos.categories_empty")}
            </p>
          )}
          {errorText("categoryId")}
        </div>

        <div>
          <label htmlFor="video-thumbnail" className="mb-1 block text-sm font-medium">
            {t("admin.videos.thumbnail_label")}
          </label>
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt={t("admin.videos.thumbnail_preview_alt")} className="mb-2 h-24 w-auto rounded-md" />
          ) : (
            video && (
              <div className="mb-2">
                <VideoThumbnail
                  thumbnailKey={video.thumbnailKey}
                  width={160}
                  height={90}
                  alt={t("admin.videos.thumbnail_preview_alt")}
                />
              </div>
            )
          )}
          <input
            id="video-thumbnail"
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFile}
            aria-describedby="video-thumbnail-help"
            className="block text-sm"
          />
          <p id="video-thumbnail-help" className="mt-1 text-xs text-muted-foreground">
            {t("admin.videos.thumbnail_help")}
          </p>
          {uploading && (
            <p role="status" className="mt-1 text-xs text-muted-foreground">
              {t("admin.videos.thumbnail_uploading")}
            </p>
          )}
          {uploadFailed && (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {t(resizeFailed ? "admin.videos.thumbnail_refused" : "admin.videos.thumbnail_upload_failed")}
            </p>
          )}
          {uploadFailed && (
            <button type="button" onClick={discardThumbnail} className="mt-1 text-xs underline underline-offset-4">
              {t("admin.videos.thumbnail_discard")}
            </button>
          )}
        </div>

        {formError && <VideoError code={formError} />}
        {justSaved && (
          <p role="status" className="text-sm text-muted-foreground">
            {t("admin.videos.saved")}
          </p>
        )}

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={saving || busy || uploading || uploadFailed}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {saving
              ? t("admin.videos.saving")
              : video
                ? t("admin.videos.save_changes")
                : t("admin.videos.save_add")}
          </button>
          <Link
            href="/admin/videos"
            className="rounded-md border border-border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            {t("admin.videos.cancel_link")}
          </Link>
        </div>
      </fieldset>
    </form>
  );
}
