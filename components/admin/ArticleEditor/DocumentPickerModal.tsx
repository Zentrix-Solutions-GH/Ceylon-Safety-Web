"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { publicConfig } from "@/lib/config.public";
import { listDocumentPickerItemsAction } from "@/lib/documents/actions/listDocumentPickerItemsAction";
import { t } from "@/messages/en";
import type { DocumentPickerItem } from "@/types/document";

interface PickedDocument {
  id: string;
  slug: string;
  title: string;
  coverImageKey: string | null;
  priceCents: number;
}

interface DocumentPickerModalProps {
  onPick: (doc: PickedDocument) => void;
  onClose: () => void;
}

export default function DocumentPickerModal({ onPick, onClose }: DocumentPickerModalProps) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<DocumentPickerItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);

  const fetchItems = useCallback(async (q: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(false);
    const result = await listDocumentPickerItemsAction({ search: q || undefined });
    if (controller.signal.aborted) return;
    if (result.ok) {
      setItems(result.items);
    } else {
      setError(true);
      setItems([]);
    }
    setLoading(false);
  }, []);

  // Initial fetch on mount only
  useEffect(() => {
    fetchItems("");
    return () => { abortRef.current?.abort(); };
  }, [fetchItems]);

  // Debounced search — skip the initial render to avoid double-fetching ""
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => { fetchItems(search); }, 300);
    return () => clearTimeout(timer);
  }, [search, fetchItems]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("editor.doc_picker.title")}
        className="flex w-full max-w-md flex-col rounded-lg bg-background shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">{t("editor.doc_picker.title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("editor.doc_picker.close")}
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
            placeholder={t("editor.doc_picker.search_placeholder")}
            aria-label={t("editor.doc_picker.search_placeholder")}
            maxLength={200}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>

        {/* Body */}
        <div className="max-h-80 overflow-y-auto px-4 py-3">
          {loading ? (
            <p className="py-4 text-center text-sm text-muted-foreground">{t("editor.doc_picker.loading")}</p>
          ) : error ? (
            <p className="py-4 text-center text-sm text-destructive" role="alert">{t("editor.doc_picker.error")}</p>
          ) : items.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("editor.doc_picker.no_documents")}{" "}
              <a href="/admin/documents" className="underline hover:text-foreground">{t("editor.doc_picker.no_documents_link")}</a>
            </p>
          ) : (
            <ul className="space-y-1">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={item.title}
                    onClick={() =>
                      onPick({
                        id: item.id,
                        slug: item.slug,
                        title: item.title,
                        coverImageKey: item.coverImageKey,
                        priceCents: item.priceCents,
                      })
                    }
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
                  >
                    {item.coverImageKey && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={`${publicConfig.mediaCdnUrl}/${item.coverImageKey}`}
                        alt={item.title}
                        className="h-10 w-10 shrink-0 rounded object-cover"
                      />
                    )}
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
