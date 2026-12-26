"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { t } from "@/messages/en";
import { getPublicDocument } from "@/app/actions/getDocument";
import DocumentDetail from "@/components/documents/DocumentDetail";
import type { PublicDocument } from "@/types/document";

export default function DocumentModal() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const slug = searchParams.get("document");

  const [doc, setDoc] = useState<PublicDocument | null>(null);
  const [loading, setLoading] = useState(false);

  const closeModal = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("document");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [router, pathname, searchParams]);

  // Fetch document when slug changes
  useEffect(() => {
    if (!slug) {
      setDoc(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getPublicDocument(slug)
      .then((result) => {
        if (cancelled) return;
        setLoading(false);
        if (result.ok) {
          setDoc(result.document);
        } else {
          setDoc(null);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setLoading(false);
        setDoc(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Escape key closes modal (WAI-ARIA dialog pattern requirement)
  useEffect(() => {
    if (!slug) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeModal();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [slug, closeModal]);

  // Scroll lock while open — uses a CSS class so concurrent overlays don't
  // prematurely restore scroll when one unmounts while another is still open
  useEffect(() => {
    if (!slug) return;
    document.body.classList.add("overflow-hidden");
    return () => {
      document.body.classList.remove("overflow-hidden");
    };
  }, [slug]);

  if (!slug) return null;

  // Loading skeleton while fetching — prevents blank modal on direct-link / slow network (AC7)
  if (loading && !doc) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("document_modal.loading")}
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        {/* Backdrop — intentionally no onClick: modal closes only via the X button */}
        <div
          className="absolute inset-0 bg-black/60"
          aria-hidden="true"
          data-testid="modal-backdrop"
        />
        <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-background shadow-2xl p-6 flex items-center justify-center min-h-[200px]">
          <button
            type="button"
            onClick={closeModal}
            aria-label={t("document_modal.close")}
            className="absolute right-4 top-4 z-20 rounded-full p-1.5 text-muted-foreground hover:bg-muted transition-colors"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          <span className="text-sm text-muted-foreground">{t("document_modal.loading")}</span>
        </div>
      </div>
    );
  }

  if (!doc) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("document_modal.aria_label", { title: doc.title })}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      {/* Backdrop — intentionally no onClick: modal closes only via the X button */}
      <div
        className="absolute inset-0 bg-black/60"
        aria-hidden="true"
        data-testid="modal-backdrop"
      />

      {/* Panel */}
      <div className="relative z-10 w-full max-w-2xl overflow-y-auto rounded-2xl bg-background shadow-2xl max-h-[90vh]">
        {/* Close button */}
        <button
          type="button"
          onClick={closeModal}
          aria-label={t("document_modal.close")}
          className="absolute right-4 top-4 z-20 rounded-full p-1.5 text-muted-foreground hover:bg-muted transition-colors"
        >
          <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <DocumentDetail key={doc.id} doc={doc} returnTo={`/documents?document=${doc.slug}`} heading="h2" />
      </div>
    </div>
  );
}
