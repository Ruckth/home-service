import type { MetadataRoute } from "next";

// Minimal web app manifest. Intentionally references only the existing
// favicon.ico (no new binary image assets are generated here).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Home Service",
    short_name: "Home Service",
    description:
      "Merchant pages, service catalog, and customer lead capture for home service businesses.",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      {
        src: "/favicon.ico",
        sizes: "any",
        type: "image/x-icon",
      },
    ],
  };
}
