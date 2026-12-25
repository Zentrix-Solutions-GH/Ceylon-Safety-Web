"use client";
import { useState } from "react";
import { t } from "@/messages/en";
import { DocumentForm } from "@/components/admin/DocumentForm";
import { DocumentLanguageFiles } from "@/components/admin/DocumentLanguageFiles";
import { PublishPanel } from "@/components/admin/PublishPanel";
import { PriceDialog } from "@/components/admin/PriceDialog";
import type { AdminDocument, DocumentLanguageSlot, DocumentStatus } from "@/types/document";
import type { Category } from "@/types/article";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface Props {
  document: AdminDocument;
  categories: Category[];
}

// ---------------------------------------------------------------------------
// DocumentEditPanels
// ---------------------------------------------------------------------------

export function DocumentEditPanels({ document: doc, categories }: Props) {
  const [status, setStatus] = useState<DocumentStatus>(doc.status);
  const [priceCents, setPriceCents] = useState<number>(doc.priceCents);
  const [updatedAt, setUpdatedAt] = useState<string>(doc.updatedAt);
  const [languageSlots, setLanguageSlots] = useState<DocumentLanguageSlot[]>(
    doc.languageSlots
  );

  // Build the merged document passed to DocumentForm so it always reads the latest
  // updatedAt, status, priceCents and languageSlots for optimistic concurrency checks.
  // A plain object (not memoised) is correct: DocumentForm has no effect that depends
  // on the document prop's object identity — only coverPreview is in its effect deps.
  // The form is never remounted (no key prop), so unsaved text survives these changes.
  const mergedDoc: AdminDocument = { ...doc, status, priceCents, updatedAt, languageSlots };

  function handleStatusChange(newStatus: DocumentStatus, newUpdatedAt: string) {
    setStatus(newStatus);
    setUpdatedAt(newUpdatedAt);
  }

  function handlePriceChange(newPriceCents: number, newUpdatedAt: string) {
    setPriceCents(newPriceCents);
    setUpdatedAt(newUpdatedAt);
  }

  function handleSaved(newUpdatedAt: string) {
    setUpdatedAt(newUpdatedAt);
  }

  return (
    <div className="space-y-8">
      {/* DocumentForm — receives merged doc with live updatedAt */}
      <DocumentForm
        mode="edit"
        document={mergedDoc}
        categories={categories}
        onSaved={handleSaved}
      />

      {/* Files section */}
      <section aria-labelledby="section-files">
        <h2 id="section-files" className="text-lg font-semibold mb-4">
          {t("admin.documents.section.files")}
        </h2>
        <DocumentLanguageFiles
          documentId={doc.id}
          slots={languageSlots}
          onSlotsChange={setLanguageSlots}
        />
      </section>

      {/* Publish section */}
      <section aria-labelledby="section-publish">
        <h2 id="section-publish" className="text-lg font-semibold mb-4">
          {t("admin.documents.section.publish")}
        </h2>
        <PublishPanel
          documentId={doc.id}
          status={status}
          updatedAt={updatedAt}
          onStatusChange={handleStatusChange}
        />
      </section>

      {/* Price section */}
      <section aria-labelledby="section-price">
        <h2 id="section-price" className="text-lg font-semibold mb-4">
          {t("admin.documents.section.price")}
        </h2>
        <PriceDialog
          documentId={doc.id}
          currentPriceCents={priceCents}
          updatedAt={updatedAt}
          onPriceChange={handlePriceChange}
        />
      </section>
    </div>
  );
}
