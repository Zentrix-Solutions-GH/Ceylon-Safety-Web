import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/messages/en";
import { getPage } from "@/lib/pages/server";
import LegalPageContent from "@/components/legal/LegalPageContent";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  // getPage is wrapped in React.cache — both this call and the page component's
  // call below are deduplicated within the same App Router request context.
  const page = await getPage("terms");
  return {
    title: page.type === "page" ? page.title : t("legal.terms.title"),
    description: t("legal.terms.description"),
    alternates: { canonical: "/terms" },
  };
}

export default async function TermsPage() {
  const page = await getPage("terms");
  if (page.type === "not_found") notFound();
  return (
    <div className="container mx-auto max-w-3xl px-4 py-10">
      <LegalPageContent page={page} />
    </div>
  );
}
