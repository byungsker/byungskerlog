"use client";

import { useEffect } from "react";
import { useCanShowAds } from "@/lib/client-auth";
import { normalizeAdsenseClientId } from "@/lib/adsense";

const ADSENSE_SCRIPT_ID = "google-adsense-script";
let adsenseLibraryLoaded = false;

interface ConditionalAdsenseScriptProps {
  clientId: string;
}

export function ConditionalAdsenseScript({ clientId }: ConditionalAdsenseScriptProps) {
  const canShowAds = useCanShowAds();
  const normalizedClientId = normalizeAdsenseClientId(clientId);

  useEffect(() => {
    const existingScript = document.getElementById(ADSENSE_SCRIPT_ID);

    if (!canShowAds || !normalizedClientId) {
      existingScript?.remove();
      return;
    }

    if (existingScript || adsenseLibraryLoaded) {
      return () => existingScript?.remove();
    }

    const script = document.createElement("script");
    script.id = ADSENSE_SCRIPT_ID;
    script.async = true;
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${normalizedClientId}`;
    script.crossOrigin = "anonymous";
    script.addEventListener("load", () => {
      adsenseLibraryLoaded = true;
    });
    document.head.appendChild(script);

    return () => {
      script.remove();
    };
  }, [canShowAds, normalizedClientId]);

  return null;
}
