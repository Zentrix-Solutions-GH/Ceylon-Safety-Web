// S-108: Public data layer for the Contact Coach page.
// Anon client only — no authentication required.
import "server-only";
import { cache } from "react";
import { createSupabaseAnonClient } from "@/lib/supabase/server";
import { getPublicSettings } from "@/lib/settings/public";
import type { Trainer, ActivityImage } from "@/types/trainer";
import type { PageRow } from "@/types/page";

export interface ContactCoachPageData {
  images: ActivityImage[];
  intro: PageRow | null;
  trainers: Trainer[];
  services: PageRow | null;
  companyContacts: {
    phone: string | null;
    email: string | null;
    whatsapp_number: string | null;
  };
}

/**
 * Fetches all data needed to render /contact-coach.
 * Uses the anon client — public data, no session read.
 * On DB errors, logs and returns safe empty values (never throws).
 */
export const getContactCoachPage = cache(async function getContactCoachPage(): Promise<ContactCoachPageData> {
  const supabase = createSupabaseAnonClient();

  const [imagesResult, trainersResult, pagesResult, settings] = await Promise.all([
    supabase
      .from("activity_images")
      .select("id,image_key,caption,alt_text,order_index,is_active")
      .eq("is_active", true)
      .order("order_index", { ascending: true, nullsFirst: false })
      .limit(10),

    supabase
      .from("trainers")
      .select("id,name,position,slug,bio,photo_key,phone,email,whatsapp_number,qualifications,experience,order_index,is_active")
      .eq("is_active", true)
      .order("order_index", { ascending: true, nullsFirst: false })
      .order("name", { ascending: true })
      .limit(50),

    supabase
      .from("pages")
      .select("id,locale,slug,title,body")
      .eq("locale", "en")
      .in("slug", ["contact-coach-intro", "contact-coach-services"]),

    getPublicSettings().catch((): Record<string, unknown> => ({})),
  ]);

  if (imagesResult.error) {
    console.error("[trainers/public] DB error fetching activity_images", imagesResult.error.message);
  }
  if (trainersResult.error) {
    console.error("[trainers/public] DB error fetching trainers", trainersResult.error.message);
  }
  if (pagesResult.error) {
    console.error("[trainers/public] DB error fetching pages", pagesResult.error.message);
  }

  const images: ActivityImage[] = (imagesResult.data ?? []) as ActivityImage[];
  const trainers: Trainer[] = (trainersResult.data ?? []) as Trainer[];
  const pages: PageRow[] = (pagesResult.data ?? []) as PageRow[];

  const intro = pages.find((p) => p.slug === "contact-coach-intro") ?? null;
  const services = pages.find((p) => p.slug === "contact-coach-services") ?? null;

  const companyContacts = {
    phone: typeof settings["contact_phone"] === "string" ? settings["contact_phone"] : null,
    email: typeof settings["contact_email"] === "string" ? settings["contact_email"] : null,
    whatsapp_number: typeof settings["whatsapp_number"] === "string" ? settings["whatsapp_number"] : null,
  };

  return { images, intro, trainers, services, companyContacts };
});
