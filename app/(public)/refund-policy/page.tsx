import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/messages/en";
import { getPage } from "@/lib/pages/server";
import LegalPageContent from "@/components/legal/LegalPageContent";
import { buildPageTitle, buildDescription, buildCanonical } from "@/components/seo/metadata";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  // getPage is wrapped in React.cache — deduplicated within the same request.
  const page = await getPage("refund-policy");
  const rawTitle = page.type === "page" ? page.title : t("legal.refund_policy.title");
  return {
    title: buildPageTitle(rawTitle),
    description: buildDescription(t("legal.refund_policy.description")),
    alternates: { canonical: buildCanonical("/refund-policy") },
  };
}

export default async function RefundPolicyPage() {
  const page = await getPage("refund-policy");
  if (page.type === "not_found") notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <LegalPageContent page={page} />
    </div>
  );
}
