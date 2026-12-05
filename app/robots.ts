import type { MetadataRoute } from "next";
import { IS_PRODUCTION, SITE_URL } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  if (!IS_PRODUCTION) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  const base = SITE_URL.replace(/\/$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/admin",
          "/api",
          "/cart",
          "/checkout",
          "/download",
          "/purchases",
          "/profile",
          "/sign-in",
          "/sign-up",
          "/forgot-password",
          "/reset-password",
          "/verify-email",
          "/suspended",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
