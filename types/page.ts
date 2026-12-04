// S-108: Page content type for rich-text pages (contact-coach-intro, contact-coach-services, etc.).

export interface PageWithRevision {
  type: 'page';
  slug: string;
  title: string;
  body: unknown; // ArticleBody JSON
  publishedAt: string; // ISO date string from published_at
  revisionId: string;
}

export interface NotFound {
  type: 'not_found';
}

export interface PageRow {
  id: string;
  locale: string;
  slug: string;
  title: string;
  body: unknown; // ArticleBody JSON from the content system (lib/content/schema)
}
