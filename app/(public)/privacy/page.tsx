import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/messages/en";
import { getPage } from "@/lib/pages/server";
import LegalPageContent from "@/components/legal/LegalPageContent";
import { buildPageTitle, buildDescription, buildCanonical } from "@/components/seo/metadata";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  // getPage is wrapped in React.cache — deduplicated within the same request.
  const page = await getPage("privacy");
  const rawTitle = page.type === "page" ? page.title : t("legal.privacy.title");
  return {
    title: buildPageTitle(rawTitle),
    description: buildDescription(t("legal.privacy.description")),
    alternates: { canonical: buildCanonical("/privacy") },
  };
}

export default async function PrivacyPage() {
  const page = await getPage("privacy");
  if (page.type === "not_found") notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <LegalPageContent page={page} />
    </div>
  );
}
