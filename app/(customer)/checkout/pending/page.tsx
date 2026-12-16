import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getBankOrderView } from "@/lib/bank/slips";
import { getCurrentUserCached } from "@/app/(customer)/user-cache";
import { SlipUpload } from "@/components/checkout/SlipUpload";
import { t } from "@/messages/en";
import type { BankOrderView } from "@/types/bank-slip";

// S-094: BankOrderView needs createdAt from the backend (see Contract section).
// Until types/bank-slip.ts is updated, we extend locally.
interface BankOrderViewWithCreatedAt extends BankOrderView {
  createdAt?: string;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EXPIRY_DAYS = 3;
const WARN_AFTER_MS = (EXPIRY_DAYS - 1) * 24 * 60 * 60 * 1000; // warn when < 1 day remains

interface Props {
  searchParams: Promise<{ order?: string }>;
}

export default async function CheckoutPendingPage({ searchParams }: Props) {
  // P1: explicit auth guard — do not rely solely on getBankOrderView returning not_allowed.
  const user = await getCurrentUserCached();
  if (!user) redirect("/auth/sign-in");

  const { order } = await searchParams;

  if (!order || !UUID_RE.test(order)) {
    notFound();
  }

  const result = await getBankOrderView(order);

  if (!result.ok) {
    notFound();
  }

  const view = result.data as BankOrderViewWithCreatedAt;
  const latestSlip = view.slips[0] ?? null;

  // AC10: payment accepted
  if (view.status === "accepted") {
    return (
      <>
        <h1>{t("checkout.bank_pending.title", { orderNumber: view.orderNumber })}</h1>
        <p>{t("checkout.bank_pending.accepted")}</p>
      </>
    );
  }

  // AC8: order expired
  if (view.status === "expired") {
    return (
      <>
        <h1>{t("checkout.bank_pending.title", { orderNumber: view.orderNumber })}</h1>
        <p>{t("checkout.bank_pending.expired")}</p>
        <Link href="/cart">{t("checkout.bank_pending.expired_cart_link")}</Link>
      </>
    );
  }

  // AC7: expiry warning (needs createdAt from backend — see Contract section)
  const isExpiringSoon =
    view.createdAt != null &&
    Date.now() > new Date(view.createdAt).getTime() + WARN_AFTER_MS;

  // Determine slip display state.
  // latestSlip.status === "accepted" means the slip itself was accepted (a slip-level status,
  // distinct from the order-level "accepted" status handled above); treat as "received".
  const slipReceived =
    latestSlip !== null &&
    (latestSlip.status === "uploaded" ||
      latestSlip.status === "awaiting_second_approval" ||
      latestSlip.status === "accepted");

  const slipRejected = latestSlip?.status === "rejected";

  return (
    <>
      <h1>{t("checkout.bank_pending.title", { orderNumber: view.orderNumber })}</h1>

      {/* AC3: order number as payment reference */}
      <section>
        <p>
          <strong>{t("checkout.bank_pending.reference_label")}:</strong>{" "}
          {view.orderNumber}
        </p>
      </section>

      {/* AC2: bank details */}
      <section>
        <h2>{t("checkout.bank_pending.bank_details_heading")}</h2>
        {view.bankDetails ? (
          <p>{view.bankDetails}</p>
        ) : (
          <p>{t("checkout.bank_pending.bank_details_empty")}</p>
        )}
      </section>

      {/* AC7: expiry warning */}
      {isExpiringSoon && (
        <p role="alert">{t("checkout.bank_pending.expiry_warning")}</p>
      )}

      {/* Slip states */}
      {slipReceived && (
        <p>{t("checkout.bank_pending.slip_received")}</p>
      )}

      {slipRejected && (
        <section>
          <h2>{t("checkout.bank_pending.rejected_heading")}</h2>
          {latestSlip.rejectionReason && (
            <p>
              {t("checkout.bank_pending.rejected_reason_prefix")}{" "}
              {latestSlip.rejectionReason}
            </p>
          )}
        </section>
      )}

      {/* AC4: upload component — shown when no slip received yet, or after rejection */}
      {(!slipReceived || slipRejected) && (
        <section>
          <h2>{t("checkout.bank_pending.upload_heading")}</h2>
          <SlipUpload orderId={view.orderId} />
        </section>
      )}
    </>
  );
}
