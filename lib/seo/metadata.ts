import type { Metadata } from "next";
import { publicConfig } from "@/lib/config.public";

export const PAGE_TITLE_SEPARATOR = " | ";
export const SITE_NAME = "CeylonSafety";
const MAX_TITLE_LEN = 60;
const suffix = PAGE_TITLE_SEPARATOR + SITE_NAME; // " | CeylonSafety" = 15 chars

export function buildPageTitle(name: string): string {
  const maxNameLen = MAX_TITLE_LEN - suffix.length;
  const trimmedName = name.length > maxNameLen ? name.slice(0, maxNameLen) : name;
  return trimmedName + suffix;
}

export function buildDescription(text: string, maxLen = 160): string {
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

export function buildCanonical(path: string): string {
  const base = publicConfig.appUrl.replace(/\/$/, "");
  const cleanPath = path.split("?")[0].split("#")[0];
  return base + cleanPath;
}

// index: false keeps the page out of search results; follow: true still lets
// crawlers pass link equity through its on-page links (nav, footer, etc.) —
// the standard "noindex, follow" pattern, not a blanket nofollow.
export const noindexMetadata: Metadata = {
  robots: { index: false, follow: true },
};
