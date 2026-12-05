import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "@/messages/en";
import { getPage } from "@/lib/pages/server";
import LegalPageContent from "@/components/legal/LegalPageContent";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  // getPage is wrapped in React.cache — deduplicated within the same request.
  const page = await getPage("disclaimer");
  return {
    title: page.type === "page" ? page.title : t("legal.disclaimer.title"),
    description: t("legal.disclaimer.description"),
    alternates: { canonical: "/disclaimer" },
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
