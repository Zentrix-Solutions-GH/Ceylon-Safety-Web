"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { isAdAllowed } from "@/lib/consent";

interface ScriptGateProps {
  clientId: string | null;
}

export function ScriptGate({ clientId }: ScriptGateProps) {
  const pathname = usePathname();
  // One-way gate: once we decide to load the script, we keep it loaded for the session.
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    if (shouldLoad) return; // already loaded
    if (!clientId) return;
    if (isAdAllowed(pathname)) {
      setShouldLoad(true);
    }
  }, [pathname, clientId, shouldLoad]);

  if (!shouldLoad || !clientId) return null;

  return (
    <Script
      strategy="afterInteractive"
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`}
      crossOrigin="anonymous"
    />
  );
}
