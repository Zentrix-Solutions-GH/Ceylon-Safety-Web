import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getPublicDocument } from "@/lib/documents/public";
import { buildPageTitle, buildDescription, buildCanonical } from "@/lib/seo/metadata";
import { publicUrl } from "@/lib/media/publicUrl";
import DocumentDetail from "@/components/documents/DocumentDetail";
import { t } from "@/messages/en";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export const revalidate = 60;

// Lets Next cache each page after its first visit. Without it the page streams on every
// request, and a missing document would answer 200 instead of 404.
export function generateStaticParams() {
  return [];
}

// getPublicDocument is cached, so the page and its metadata share one database read.
async function loadDocument(slug: string) {
  if (!/^[a-zA-Z0-9-]{1,120}$/.test(slug)) return { ok: false, code: "not_found" } as const;
  return getPublicDocument(slug);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await loadDocument(slug);
  if (!result.ok) return { title: buildPageTitle(t("documents.page.title")) };
  const { document } = result;
  const title = buildPageTitle(document.title);
  const description = buildDescription(document.description ?? t("documents.page.description"));
  return {
    title,
    description,
    alternates: { canonical: buildCanonical(`/documents/${document.slug}`) },
    // Without a cover the site image from the root layout is used.
    ...(document.coverImageKey
      ? { openGraph: { title, description, images: [{ url: publicUrl(document.coverImageKey) }] } }
      : {}),
  };
}

export default async function DocumentPage({ params }: PageProps) {
  const { slug } = await params;
  const result = await loadDocument(slug);

  if (!result.ok) {
    if (result.code === "redirect") permanentRedirect(`/documents/${result.newSlug}`);
    if (result.code === "not_found") notFound();
    // A 404 here would tell search engines the document is gone. Show the error page instead.
    throw new Error("document_load_failed");
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
      <Link
        href="/documents"
        className="mb-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        {t("documents.detail.back_link_text")}
      </Link>
      <DocumentDetail
        doc={result.document}
        returnTo={`/documents/${result.document.slug}`}
        heading="h1"
      />
    </div>
  );
}
