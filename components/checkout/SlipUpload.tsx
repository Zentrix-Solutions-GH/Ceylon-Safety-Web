"use client";

import { useRef, useState } from "react";
import { uploadBankSlip } from "@/lib/bank/slips";
import { t } from "@/messages/en";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "application/pdf"];
// Keep in sync with SLIP_MAX_BYTES in lib/config.ts (server-only; cannot import here).
const MAX_BYTES = 6 * 1024 * 1024; // 6 MB

interface Props {
  orderId: string;
}

type UploadState = "idle" | "uploading" | "success";

export function SlipUpload({ orderId }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [error, setError] = useState<string | null>(null);

  if (uploadState === "success") {
    return <p>{t("checkout.bank_pending.slip_received")}</p>;
  }

  async function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setError(null);

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError(t("checkout.bank_pending.error.type"));
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (file.size > MAX_BYTES) {
      setError(t("checkout.bank_pending.error.size"));
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    setUploadState("uploading");
    const formData = new FormData();
    formData.append("file", file);

    const result = await uploadBankSlip(orderId, formData);

    if (result.ok) {
      setUploadState("success");
      return;
    }

    setUploadState("idle");
    if (inputRef.current) inputRef.current.value = "";

    if (result.code === "rate_limited") {
      setError(t("checkout.bank_pending.error.rate_limited"));
    } else if (result.code === "slip_invalid") {
      setError(t("checkout.bank_pending.error.slip_invalid"));
    } else {
      setError(t("checkout.bank_pending.error.upload_failed"));
    }
  }

  return (
    <div>
      <label htmlFor="slip-file">{t("checkout.bank_pending.upload_label")}</label>
      <input
        ref={inputRef}
        id="slip-file"
        type="file"
        accept=".jpg,.jpeg,.png,.pdf"
        onChange={handleChange}
        disabled={uploadState === "uploading"}
      />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export default SlipUpload;
