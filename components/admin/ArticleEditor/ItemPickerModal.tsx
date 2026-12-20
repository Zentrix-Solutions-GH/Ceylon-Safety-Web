"use client";

import { useState, useEffect, useCallback } from "react";
import { publicConfig } from "@/lib/config.public";
import { listPickerItemsAction } from "@/lib/videos/actions/listPickerItemsAction";
import { t } from "@/messages/en";
import type { PickerItem } from "@/types/video";

interface PickedVideo {
  id: string;
  title: string;
  thumbnailKey: string;
}

interface ItemPickerModalProps {
  onPick: (video: PickedVideo) => void;
  onClose: () => void;
}

export default function ItemPickerModal({ onPick, onClose }: ItemPickerModalProps) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<PickerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchItems = useCallback(async (q: string) => {
    setLoading(true);
    setError(false);
    const result = await listPickerItemsAction({ kind: "video", search: q || undefined });
    if (result.ok) {
      setItems(result.items);
    } else {
      setError(true);
      setItems([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchItems("");
  }, [fetchItems]);

  // Debounce search input — EC1
  useEffect(() => {
    const timer = setTimeout(() => { fetchItems(search); }, 300);
    return () => clearTimeout(timer);
  }, [search, fetchItems]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("editor.picker.title")}
        className="flex w-full max-w-md flex-col rounded-lg bg-background shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">{t("editor.picker.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("editor.picker.close")}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            ✕
          </button>
        </div>

        {/* Search */}
        <div className="border-b px-4 py-3">
          <input
            type="search"
            role="searchbox"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("editor.picker.search_placeholder")}
            aria-label={t("editor.picker.search_placeholder")}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        {/* Body */}
        <div className="max-h-80 overflow-y-auto px-4 py-3">
          {loading ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t("editor.picker.loading")}</p>
          ) : error ? (
            <p className="py-4 text-center text-sm text-destructive" role="alert">{t("editor.picker.error")}</p>
          ) : items.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("editor.picker.no_videos")}{" "}
              <a href="/admin/videos" className="underline hover:text-foreground">{t("editor.picker.no_videos_link")}</a>
            </p>
          ) : (
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onPick({ id: item.id, title: item.title, thumbnailKey: item.thumbnailKey })}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`${publicConfig.mediaCdnUrl}/${item.thumbnailKey}`}
                      alt={item.title}
                      className="h-10 w-10 shrink-0 rounded object-cover"
                    />
                    <span className="flex-1 truncate">{item.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
