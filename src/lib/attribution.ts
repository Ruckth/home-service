export type Attribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  gclid?: string;
  fbclid?: string;
  referrer?: string;
  landingUrl?: string;
  device?: string;
  source?: string;
  campaign?: string;
  capturedAt?: number;
};

const STORAGE_KEY = "home_service_attribution";

function getDevice() {
  if (typeof navigator === "undefined") return "server";
  const userAgent = navigator.userAgent.toLowerCase();
  if (/mobile|iphone|android/.test(userAgent)) return "mobile";
  if (/ipad|tablet/.test(userAgent)) return "tablet";
  return "desktop";
}

export function captureAttributionFromLocation(): Attribution {
  if (typeof window === "undefined") {
    return { source: "server", capturedAt: Date.now() };
  }

  const params = new URLSearchParams(window.location.search);
  const attribution: Attribution = {
    utmSource: params.get("utm_source") || undefined,
    utmMedium: params.get("utm_medium") || undefined,
    utmCampaign: params.get("utm_campaign") || undefined,
    utmContent: params.get("utm_content") || undefined,
    utmTerm: params.get("utm_term") || undefined,
    gclid: params.get("gclid") || undefined,
    fbclid: params.get("fbclid") || undefined,
    referrer: document.referrer || undefined,
    landingUrl: window.location.href,
    device: getDevice(),
    capturedAt: Date.now(),
  };

  attribution.source =
    attribution.utmSource ||
    (attribution.gclid ? "google_ads" : undefined) ||
    (attribution.fbclid ? "facebook_ads" : undefined) ||
    (attribution.referrer ? "referral" : "direct");
  attribution.campaign = attribution.utmCampaign;

  const previous = readStoredAttribution();
  const merged = { ...previous, ...attribution };
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  return merged;
}

export function readStoredAttribution(): Attribution | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = window.sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as Attribution;
  } catch {
    return undefined;
  }
}

export function encodeAttributionRef(attribution?: Attribution) {
  if (!attribution) return undefined;
  const payload = JSON.stringify({
    s: attribution.source,
    c: attribution.campaign,
    t: attribution.capturedAt,
  });
  return btoa(payload).replaceAll("=", "");
}
