"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { t } from "@/messages/en";
import DataTable, { type Column } from "@/components/admin/DataTable";
import ArticleStatusBadge from "@/components/admin/ArticleStatusBadge";
import VideoThumbnail from "@/components/admin/VideoThumbnail";
import type { Category } from "@/types/article";
import type { AdminVideoRow, VideoStatus } from "@/types/video";

export type VideoFilterStatus = VideoStatus | "scheduled" | "";

interface Props {
  videos: AdminVideoRow[];
  hasMore: boolean;
  currentPage: number;
  categories: Category[];
  initialStatus: VideoFilterStatus;
  initialCategory: string;
  initialSearch: string;
  showDeleted: boolean;
}

const CONTROL_CLASS = "rounded-md border border-border bg-background px-3 py-1.5 text-sm";
/** The filter part of a URL, to tell our own navigations apart from outside ones. */
function filterKey(status: string, category: string, search: string, deleted: boolean): string {
  return JSON.stringify([status, category, search, deleted]);
}

const PAGE_BUTTON_CLASS = "rounded-md border border-border px-3 py-1.5 text-sm disabled:opacity-40";

function formatDate(value: string | null): string {
  // A fixed zone, so the server and the browser render the same date.
  return value
    ? new Date(value).toLocaleDateString("en-LK", { timeZone: "Asia/Colombo" })
    : t("admin.videos.no_date");
}

export default function VideosPageClient({
  videos,
  hasMore,
  currentPage,
  categories,
  initialStatus,
  initialCategory,
  initialSearch,
  showDeleted,
}: Props) {
  const router = useRouter();
  const [status, setStatus] = useState<VideoFilterStatus>(initialStatus);
  const [category, setCategory] = useState(initialCategory);
  const [search, setSearch] = useState(initialSearch);
  const [deleted, setDeleted] = useState(showDeleted);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The filters of the list on screen, as the server read them from the URL.
  const shownKey = filterKey(initialStatus, initialCategory, initialSearch, showDeleted);
  // Paging waits while a search is pending or a filter change is loading.
  const filtersPending = filterKey(status, category, search.trim(), deleted) !== shownKey;

  // The latest filters asked for and not yet on screen.
  const requested = useRef<string | null>(null);
  // Set when a link or Back takes over, so that the controls take the next list's filters.
  const interrupted = useRef(false);
  const shown = useRef({ videos, key: shownKey });

  // Every navigation brings a new `videos` array.
  useEffect(() => {
    if (shown.current.videos === videos) return;
    const changed = shownKey !== shown.current.key;
    shown.current = { videos, key: shownKey };

    if (requested.current !== null) {
      // An older answer of ours must not undo newer input.
      if (requested.current === shownKey) requested.current = null;
      return;
    }
    if (!changed && !interrupted.current) return;

    interrupted.current = false;
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    setStatus(initialStatus);
    setCategory(initialCategory);
    setSearch(initialSearch);
    setDeleted(showDeleted);
  }, [videos, shownKey, initialStatus, initialCategory, initialSearch, showDeleted]);

  // A pending search must not fire after the user has left by a link or Back.
  useEffect(() => {
    function leave() {
      if (searchDebounce.current) clearTimeout(searchDebounce.current);
      requested.current = null;
      interrupted.current = true;
    }
    function onClick(event: MouseEvent) {
      // A new tab or an in-page anchor does not leave this list.
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest("a[href]");
      if (link && !link.getAttribute("href")!.startsWith("#")) leave();
    }
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", leave);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", leave);
    };
  }, []);

  function navigate(filters: Record<string, string>, page = "") {
    const params = new URLSearchParams(Object.entries({ ...filters, page }).filter(([, value]) => value));
    router.replace("/admin/videos?" + params.toString());
  }

  // Builds the URL from the current control values, not the address bar: router.replace
  // is not applied yet when a second change follows quickly.
  function updateUrl(changes: Record<string, string>) {
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    const next: Record<string, string> = {
      status,
      category,
      search: search.trim(),
      deleted: deleted ? "1" : "",
      ...changes,
    };
    requested.current = filterKey(next.status, next.category, next.search, next.deleted === "1");
    interrupted.current = false;
    navigate(next);
  }

  // Paging keeps the filters of the list on screen.
  function goToPage(page: number) {
    navigate(
      {
        status: initialStatus,
        category: initialCategory,
        search: initialSearch,
        deleted: showDeleted ? "1" : "",
      },
      String(page)
    );
  }

  function handleSearch(value: string) {
    setSearch(value);
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => updateUrl({ search: value.trim() }), 300);
  }

  useEffect(() => {
    return () => {
      if (searchDebounce.current) clearTimeout(searchDebounce.current);
    };
  }, []);

  const columns: Column<AdminVideoRow>[] = [
    {
      key: "thumbnail",
      header: t("admin.videos.col_thumbnail"),
      render: (row) => (
        <VideoThumbnail
          data-testid={`video-thumb-${row.id}`}
          thumbnailKey={row.thumbnailKey}
          width={32}
          height={18}
          alt=""
        />
      ),
    },
    {
      key: "title",
      header: t("admin.videos.col_title"),
      render: (row) => <span className="font-medium">{row.title}</span>,
    },
    { key: "category", header: t("admin.videos.col_category"), render: (row) => row.categoryName },
    {
      key: "status",
      header: t("admin.videos.col_status"),
      render: (row) => (
        <ArticleStatusBadge status={row.computedStatus} data-testid={`status-badge-${row.id}`} />
      ),
    },
    { key: "publishedAt", header: t("admin.videos.col_published"), render: (row) => formatDate(row.publishedAt) },
    { key: "updatedAt", header: t("admin.videos.col_updated"), render: (row) => formatDate(row.updatedAt) },
  ];

  // Deleted videos cannot be edited.
  if (!showDeleted) {
    columns.push({
      key: "actions",
      header: t("admin.videos.col_actions"),
      render: (row) => (
        <Link
          href={`/admin/videos/${row.id}/edit`}
          aria-label={t("admin.videos.edit_aria", { title: row.title })}
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          {t("admin.videos.edit_link")}
        </Link>
      ),
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("admin.videos.page_title")}</h1>
        <Link
          href="/admin/videos/new"
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          {t("admin.videos.add_button")}
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <select
          data-testid="filter-status"
          aria-label={t("admin.videos.filter_status_label")}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as VideoFilterStatus);
            updateUrl({ status: e.target.value });
          }}
          className={CONTROL_CLASS}
        >
          <option value="">{t("admin.articles.filter_status_all")}</option>
          <option value="draft">{t("admin.articles.filter_status_draft")}</option>
          <option value="scheduled">{t("admin.articles.filter_status_scheduled")}</option>
          <option value="published">{t("admin.articles.filter_status_published")}</option>
          <option value="hidden">{t("admin.articles.filter_status_hidden")}</option>
        </select>

        <select
          data-testid="filter-category"
          aria-label={t("admin.videos.filter_category_label")}
          value={category}
          onChange={(e) => {
            setCategory(e.target.value);
            updateUrl({ category: e.target.value });
          }}
          className={CONTROL_CLASS}
        >
          <option value="">{t("admin.articles.filter_category_all")}</option>
          {categories.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>

        <input
          data-testid="filter-search"
          type="search"
          maxLength={100}
          aria-label={t("admin.videos.search_label")}
          placeholder={t("admin.videos.search_placeholder")}
          value={search}
          onChange={(e) => handleSearch(e.target.value)}
          className={`${CONTROL_CLASS} min-w-[200px]`}
        />

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={deleted}
            onChange={(e) => {
              setDeleted(e.target.checked);
              updateUrl({ deleted: e.target.checked ? "1" : "" });
            }}
          />
          {t("admin.videos.show_deleted")}
        </label>
      </div>

      {videos.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{t("admin.videos.empty")}</p>
      ) : (
        <DataTable columns={columns} rows={videos} getRowKey={(row) => row.id} />
      )}

      {(currentPage > 1 || hasMore) && (
        <div className="flex items-center justify-between pt-2">
          <button
            type="button"
            data-testid="pagination-prev"
            onClick={() => goToPage(currentPage - 1)}
            disabled={filtersPending || currentPage <= 1}
            className={PAGE_BUTTON_CLASS}
          >
            {t("admin.videos.page_prev")}
          </button>
          <span className="text-sm text-muted-foreground">
            {t("admin.videos.page_label", { current: String(currentPage) })}
          </span>
          <button
            type="button"
            data-testid="pagination-next"
            onClick={() => goToPage(currentPage + 1)}
            disabled={filtersPending || !hasMore}
            className={PAGE_BUTTON_CLASS}
          >
            {t("admin.videos.page_next")}
          </button>
        </div>
      )}
    </div>
  );
}
