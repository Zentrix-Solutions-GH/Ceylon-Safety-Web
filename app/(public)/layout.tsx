// AC2: public layout — Header, main, Footer, AdsScriptGate.
// No server-session reads allowed here — enforced by scripts/check-public-pages.ts.
// S-108: WhatsAppButtonServer reads only public (anon) settings — not an auth/session read.
import type { ReactNode } from "react";
import type { Metadata } from "next";
import Header from "@/components/layout/Header";
import Footer from "@/components/layout/Footer";
import { AdsScriptGate } from "@/components/layout/AdsScriptGate";
import WhatsAppButtonServer from "@/components/shared/WhatsAppButtonServer";
import { getAdsSettings } from "@/lib/settings/ads";

export async function generateMetadata(): Promise<Metadata> {
  try {
    const ads = await getAdsSettings();
    if (!ads.clientId) return {};
    return { other: { "google-adsense-account": ads.clientId } };
  } catch {
    return {};
  }
}

export default function PublicLayout({
  children,
  modal,
}: {
  children: ReactNode;
  modal: ReactNode;
}) {
  return (
    <>
      <Header />
      {/* AC1/AC9: id="main-content" is the skip-link target */}
      <main id="main-content" tabIndex={-1}>{children}</main>
      {modal}
      <Footer />
      {/* S-113: AdsScriptGate — loads AdSense script after consent on allow-listed paths */}
      <AdsScriptGate />
      {/* S-108 AC6: floating WhatsApp button — shown on all public pages */}
      <WhatsAppButtonServer />
    </>
  );
}
