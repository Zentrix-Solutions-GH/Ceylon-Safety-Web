"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { t } from "@/messages/en";
import { USERS_PAGE_SIZE } from "@/types/user";
import type { UserListItem } from "@/types/user";

// ─── Types ────────────────────────────────────────────────────────────────────

interface UsersListClientProps {
  items: UserListItem[];
  total: number;
  page: number;
  search: string;
  error?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const SL_TZ = "Asia/Colombo";
const PAGE_SIZE = USERS_PAGE_SIZE;
const SEARCH_MIN = 3;

function formatDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-LK", {
      timeZone: SL_TZ,
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function errorText(code: string): string {
  if (code === "rate_limited") return t("admin.users.error.rate_limited");
  if (code === "validation_failed") return t("admin.users.error.validation_failed");
  return t("admin.users.error.unknown");
}

// ─── Pagination ───────────────────────────────────────────────────────────────

interface PaginationProps {
  page: number;
  total: number;
  onPageChange: (p: number) => void;
}

function Pagination({ page, total, onPageChange }: PaginationProps) {
  const totalPages = Math.ceil(total / PAGE_SIZE);
  if (totalPages <= 1) return null;

  const pages: number[] = [];
  for (let i = Math.max(1, page - 2); i <= Math.min(totalPages, page + 2); i++) {
    pages.push(i);
  }

  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-2">
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className="rounded border px-3 py-1 text-sm disabled:opacity-40"
      >
        {t("admin.users.page_prev")}
      </button>
      <span className="text-sm text-muted-foreground">
        {t("admin.users.page_label", {
          current: String(page),
          total: String(totalPages),
        })}
      </span>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= totalPages}
        className="rounded border px-3 py-1 text-sm disabled:opacity-40"
      >
        {t("admin.users.page_next")}
      </button>
    </nav>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function UsersListClient({
  items,
  total,
  page,
  search,
  error,
}: UsersListClientProps) {
  const router = useRouter();
  const [inputValue, setInputValue] = useState(search);
  const [showHint, setShowHint] = useState(false);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // Empty input clears the search and shows the full list.
    // 1–2 chars: show hint, do not navigate.
    if (inputValue.length > 0 && inputValue.length < SEARCH_MIN) {
      setShowHint(true);
      return;
    }
    setShowHint(false);
    const params = new URLSearchParams();
    if (inputValue) params.set("search", inputValue);
    params.set("page", "1");
    router.replace(`/admin/users?${params.toString()}`);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const val = e.target.value;
    setInputValue(val);
    setShowHint(val.length > 0 && val.length < SEARCH_MIN);
  }

  function handlePageChange(p: number) {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    params.set("page", String(p));
    router.replace(`/admin/users?${params.toString()}`);
  }

  return (
    <div>
      {/* Search form */}
      <form onSubmit={handleSubmit} className="mb-4 flex gap-2">
        <label htmlFor="users-search" className="sr-only">
          {t("admin.users.search_label")}
        </label>
        <input
          id="users-search"
          role="searchbox"
          type="search"
          value={inputValue}
          onChange={handleChange}
          placeholder={t("admin.users.search_placeholder")}
          className="w-full max-w-sm rounded border px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          aria-describedby={showHint ? "users-search-hint" : undefined}
        />
        <button type="submit" className="rounded bg-primary px-4 py-1.5 text-sm text-primary-foreground">
          {t("admin.users.search_label")}
        </button>
      </form>

      {showHint && (
        <p id="users-search-hint" className="mb-3 text-sm text-muted-foreground">
          {t("admin.users.search_hint")}
        </p>
      )}

      {/* Error banner */}
      {error && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {errorText(error)}
        </p>
      )}

      {/* Table */}
      {items.length === 0 && !error ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {t("admin.users.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50 text-left">
                <th className="px-4 py-2 font-medium">{t("admin.users.table.name")}</th>
                <th className="px-4 py-2 font-medium">{t("admin.users.table.email")}</th>
                <th className="px-4 py-2 font-medium">{t("admin.users.table.joined")}</th>
                <th className="px-4 py-2 font-medium">{t("admin.users.table.status")}</th>
                <th className="px-4 py-2 font-medium text-right">{t("admin.users.table.paid_orders")}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((user) => (
                <tr key={user.id} className="border-b last:border-0">
                  <td className="px-4 py-2">
                    {user.status === "deleted"
                      ? t("admin.users.deleted_user")
                      : user.displayName || "—"}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {user.email ?? "—"}
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {formatDate(user.joinedAt)}
                  </td>
                  <td className="px-4 py-2">{user.status}</td>
                  <td className="px-4 py-2 text-right">{user.paidOrdersCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} total={total} onPageChange={handlePageChange} />
    </div>
  );
}
