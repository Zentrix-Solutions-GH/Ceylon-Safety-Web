import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/messages/en";
import { getPage } from "@/lib/pages/server";
import LegalPageContent from "@/components/legal/LegalPageContent";
import { buildPageTitle, buildDescription, buildCanonical } from "@/components/seo/metadata";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  // getPage is wrapped in React.cache — deduplicated within the same request.
  const page = await getPage("disclaimer");
  const rawTitle = page.type === "page" ? page.title : t("legal.disclaimer.title");
  return {
    title: buildPageTitle(rawTitle),
    description: buildDescription(t("legal.disclaimer.description")),
    alternates: { canonical: buildCanonical("/disclaimer") },
  };
}

export default async function DisclaimerPage() {
  const page = await getPage("disclaimer");
  if (page.type === "not_found") notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <LegalPageContent page={page} />
    </div>
  );
}
