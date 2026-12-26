"use client";

import { useEffect, useState, useRef } from "react";
import { formatCount, formatPrice } from "@/lib/utils/price";
import { useRouter } from "next/navigation";
import { t } from "@/messages/en";
import { addToCart } from "@/app/actions/cart";
import LockedPreview from "@/components/documents/LockedPreview";
import LanguagePicker from "@/components/documents/LanguagePicker";
import type { PublicDocument, DocumentLanguage, DocKind } from "@/types/document";
import type { MessageKey } from "@/messages/en";

const DOC_KIND_LABEL: Record<DocKind, MessageKey> = {
  checklist: "document_modal.kind.checklist",
  safety_sign: "document_modal.kind.safety_sign",
  toolbox_talk: "document_modal.kind.toolbox_talk",
};

type CartStatus =
  | { type: "idle" }
  | { type: "loading" }
  | { type: "toast"; message: string }
  | { type: "inline_error"; message: string };

// Remembers, in this tab only, that the buyer pressed the button before signing in.
// Without it, anyone could fill a visitor's cart by sending them a link with ?add=.
const PENDING_ADD_KEY = "cs_add_after_sign_in";

function rememberPendingAdd(value: string) {
  try {
    sessionStorage.setItem(PENDING_ADD_KEY, value);
  } catch {
    // Storage blocked: after sign-in the buyer presses the button again.
  }
}

function takePendingAdd(): string | null {
  try {
    const value = sessionStorage.getItem(PENDING_ADD_KEY);
    sessionStorage.removeItem(PENDING_ADD_KEY);
    return value;
  } catch {
    return null;
  }
}

interface Props {
  doc: PublicDocument;
  /** This page's own address. Sign-in sends the buyer back to it with ?add= and ?lang=. */
  returnTo: string;
  /** h1 on the document page, h2 inside the popup. */
  heading: "h1" | "h2";
}

/** Preview, price, language choice and cart buttons: shared by the popup and /documents/[slug]. */
export default function DocumentDetail({ doc, returnTo, heading: Heading }: Props) {
  const router = useRouter();
  const [selectedLang, setSelectedLang] = useState<DocumentLanguage | null>(doc.languages[0] ?? null);
  const [status, setStatus] = useState<CartStatus>({ type: "idle" });
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clear any pending toast timer on unmount to prevent stale setStatus calls
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Back from sign-in (frontend design 8.4): add the chosen document once, then clean the address.
  const returnHandled = useRef(false);
  useEffect(() => {
    const url = new URL(window.location.href);
    const add = url.searchParams.get("add");
    if (!add || returnHandled.current) return;
    returnHandled.current = true;
    const lang = doc.languages.find((l) => l === url.searchParams.get("lang"));
    url.searchParams.delete("add");
    url.searchParams.delete("lang");
    router.replace(url.pathname + url.search, { scroll: false });
    if (add !== doc.id || !lang || doc.unavailable) return;
    setSelectedLang(lang);
    if (takePendingAdd() !== `${add}:${lang}`) return;
    void addLanguageToCart(lang, () => setStatus({ type: "idle" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for the address the buyer arrived with
  }, []);

  function redirectToSignIn(lang: DocumentLanguage) {
    setStatus({ type: "idle" });
    rememberPendingAdd(`${doc.id}:${lang}`);
    const next = `${returnTo}${returnTo.includes("?") ? "&" : "?"}add=${doc.id}&lang=${lang}`;
    router.push(`/sign-in?next=${encodeURIComponent(next)}`);
  }

  // Clear toast after 3s
  function showToast(message: string) {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setStatus({ type: "toast", message });
    toastTimerRef.current = setTimeout(() => setStatus({ type: "idle" }), 3000);
  }

  function handleAddToCart() {
    if (!selectedLang || status.type === "loading") return;
    void addLanguageToCart(selectedLang, () => redirectToSignIn(selectedLang));
  }

  async function addLanguageToCart(lang: DocumentLanguage, onSignedOut: () => void) {
    setStatus({ type: "loading" });

    const result = await addToCart(doc.id, lang);

    if (!result.ok) {
      if (result.code === "not_signed_in") { onSignedOut(); return; }
      if (result.code === "already_in_cart") {
        showToast(t("document_modal.toast.already_in_cart"));
        return;
      }
      if (result.code === "cart_full") {
        showToast(t("document_modal.toast.cart_full"));
        return;
      }
      if (result.code === "document_unavailable") {
        setStatus({ type: "inline_error", message: t("document_modal.toast.unavailable") });
        return;
      }
      showToast(t("document_modal.toast.unavailable"));
      return;
    }

    router.refresh(); // revalidates server components so header cart count updates (AC3)
    showToast(t("document_modal.toast.added"));
  }

  async function handleBuyNow() {
    if (!selectedLang || status.type === "loading") return;
    setStatus({ type: "loading" });

    const result = await addToCart(doc.id, selectedLang);

    if (!result.ok) {
      if (result.code === "not_signed_in") { redirectToSignIn(selectedLang); return; }
      if (result.code === "document_unavailable") {
        setStatus({ type: "inline_error", message: t("document_modal.toast.unavailable") });
        return;
      }
      if (result.code === "cart_full") {
        showToast(t("document_modal.toast.cart_full"));
        return;
      }
      // already_in_cart → still proceed to checkout
    }

    router.push("/checkout");
  }

  const isLoading = status.type === "loading";
  const hasNoLanguages = doc.languages.length === 0 || doc.unavailable;

  return (
    <div className="grid grid-cols-1 md:grid-cols-5">
      {/* Left: cover preview */}
      <div className="md:col-span-2 px-5 pt-5 pb-0 md:pb-5">
        <LockedPreview coverImageKey={doc.coverImageKey} title={doc.title} />

        {/* Doc stats */}
        <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
          {doc.pageCount != null && doc.pageCount > 0 && (
            <span className="flex items-center gap-1">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              {t("document_modal.stat.pages", { count: String(doc.pageCount) })}
            </span>
          )}
          {doc.downloadCount > 0 && (
            <span className="flex items-center gap-1">
              <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
              </svg>
              {t("document_modal.stat.downloads", { count: formatCount(doc.downloadCount) })}
            </span>
          )}
        </div>
      </div>

      {/* Right: details */}
      <div className="md:col-span-3 p-5 md:pl-4 flex flex-col gap-3">
        {/* Kind + category badges */}
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
            {t(DOC_KIND_LABEL[doc.docKind])}
          </span>
          {doc.categoryName && (
            <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
              {doc.categoryName}
            </span>
          )}
        </div>

        {/* Title */}
        <Heading className="text-lg font-bold leading-snug">{doc.title}</Heading>

        {/* Price */}
        <p className="text-3xl font-extrabold text-primary">
          {t("document_modal.price", { price: formatPrice(doc.priceCents) })}
        </p>

        {/* Description */}
        {doc.description && (
          <p className="text-sm text-muted-foreground leading-relaxed border-t pt-3">
            {doc.description}
          </p>
        )}

        {/* Language picker */}
        {hasNoLanguages ? (
          <p className="text-sm text-destructive" aria-live="polite">
            {t("document_modal.unavailable_message")}
          </p>
        ) : (
          <div className="border-t pt-3">
            <p className="mb-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">{t("language_picker.label")}</p>
            <LanguagePicker
              availableLanguages={doc.languages}
              selected={selectedLang}
              onChange={setSelectedLang}
              disabled={isLoading}
            />
          </div>
        )}

        {/* Inline error */}
        {status.type === "inline_error" && (
          <p className="text-sm text-destructive" role="alert">{status.message}</p>
        )}

        {/* Toast */}
        {status.type === "toast" && (
          <p className="text-sm text-foreground" role="status" aria-live="polite">{status.message}</p>
        )}

        {/* CTA buttons */}
        <div className="mt-auto flex flex-col gap-2 pt-2">
          <button
            type="button"
            onClick={handleAddToCart}
            disabled={isLoading || hasNoLanguages}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            {!isLoading && (
              <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
            )}
            {isLoading
              ? t("document_modal.adding")
              : hasNoLanguages
                ? t("document_modal.unavailable_label")
                : t("document_modal.add_to_cart")}
          </button>
          <button
            type="button"
            onClick={handleBuyNow}
            disabled={isLoading || hasNoLanguages}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-primary px-4 py-2.5 text-sm font-semibold text-primary hover:bg-primary/10 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
          >
            {isLoading ? t("document_modal.buying") : t("document_modal.buy_now")}
          </button>
        </div>
      </div>
    </div>
  );
}
