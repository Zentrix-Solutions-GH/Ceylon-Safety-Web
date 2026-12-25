import type { NextConfig } from "next";
import {
  buildPublicCsp,
  buildPrivateCsp,
  buildStaticHeaders,
  cspHeaderName,
} from "@/lib/security/headers";

// Scope cut (S-030): per-path CSP overrides (PayHere form-action on /checkout,
// Turnstile on auth pages, data: on /admin/security) are applied by middleware
// in S-033. next.config.ts provides the strictest baseline private policy
// (/profile sentinel) which is safe in report-only mode. Do NOT switch
// CSP_MODE to enforce until S-033 is live — see story Out of scope.
const PRIVATE_SENTINEL = "/profile";

const PRIVATE_SOURCE =
  "/(sign-in|sign-up|forgot-password|reset-password|verify-email|suspended|admin|cart|checkout|download|purchases|profile|api)(.*)";

const PUBLIC_SOURCE =
  "/((?!sign-in|sign-up|forgot-password|reset-password|verify-email|suspended|admin|cart|checkout|download|purchases|profile|api).*)";

const nextConfig: NextConfig = {
  output: "standalone",
  // Bundle the Noto Sans font file used by @react-pdf/renderer in the invoice route.
  // Vercel's output-file tracing does not follow arbitrary lib/ references by default.
  outputFileTracingIncludes: {
    "/api/invoice/[orderId]": ["./lib/invoices/fonts/**"],
  },
  images: {
    remotePatterns: [
      // R2 public bucket and YouTube thumbnails added during S-001 infra setup
      // localhost: dev server serves media at localhost:3000. Dev-only — excluded from production
      // builds to prevent SSRF via the Next.js image optimizer.
      ...(process.env.NODE_ENV === "development"
        ? [
            { protocol: "http" as const, hostname: "localhost", port: "3000" },
            { protocol: "http" as const, hostname: "localhost", port: "54321" },
          ]
        : []),
    ],
  },
  async redirects() {
    return [
      // S-110: footer previously linked /refund; canonical address is /refund-policy.
      { source: "/refund", destination: "/refund-policy", permanent: true },
    ];
  },
  async headers() {
    const headerName = cspHeaderName();
    const privateStaticHeaders = buildStaticHeaders(PRIVATE_SENTINEL);

    return [
      // Public pages — host-list CSP, no nonces, static-friendly
      {
        source: PUBLIC_SOURCE,
        headers: [
          { key: headerName, value: buildPublicCsp() },
        ],
      },
      // Private pages — strictest baseline CSP + no-store + noindex
      // Per-path overrides (PayHere, Turnstile, data:) are applied by S-033 middleware.
      {
        source: PRIVATE_SOURCE,
        headers: [
          { key: headerName, value: buildPrivateCsp(PRIVATE_SENTINEL) },
          ...privateStaticHeaders,
        ],
      },
      // Admin also uploads images straight to R2. Listed after the private entry:
      // for the same header key, the last match wins.
      ...["/admin", "/admin/:path*"].map((source) => ({
        source,
        headers: [{ key: headerName, value: buildPrivateCsp("/admin") }],
      })),
    ];
  },
};

export default nextConfig;
