import type { MetadataRoute } from "next";

/**
 * Web app manifest. Lets buyers, Wingers and admins add Winger Connect to an
 * Android home screen and open it full screen, like an installed app.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Winger Connect",
    short_name: "Winger",
    description:
      "Buy from approved Tanzanian Wingers, with seller documents and certificates reviewed by people.",
    start_url: "/?source=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7f2e7",
    theme_color: "#123a2e",
    lang: "en",
    categories: ["shopping", "business"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Marketplace", url: "/marketplace", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "My orders", url: "/account/orders", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Winger workspace", url: "/seller", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
