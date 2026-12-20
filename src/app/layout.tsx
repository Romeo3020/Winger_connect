import type { Metadata, Viewport } from "next";
import { Fraunces, Manrope } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";

const display = Fraunces({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--font-display-loaded",
  display: "swap",
  axes: ["SOFT", "WONK"],
});

const sans = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-loaded",
  display: "swap",
});

/**
 * Every page renders from live database and session state; nothing is statically
 * baked at build time (which also keeps secrets out of the build step).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Winger Connect - Tanzanian craft marketplace",
    template: "%s | Winger Connect",
  },
  description:
    "Winger Connect is a marketplace for Tanzanian artisans, gemstone dealers and craft sellers. Browse by category, check seller verification and order with transparent pricing.",
  applicationName: "Winger Connect",
  formatDetection: { telephone: false },
  // Installed-app behaviour: the manifest comes from src/app/manifest.ts.
  appleWebApp: {
    capable: true,
    title: "Winger Connect",
    statusBarStyle: "black-translucent",
  },
  icons: {
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0b2d6b",
  width: "device-width",
  initialScale: 1,
  // Lets the app draw under the phone's notch and gesture bar; CSS adds safe-area padding.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${sans.variable}`} style={{ "--font-display": "var(--font-display-loaded)", "--font-sans": "var(--font-sans-loaded)" } as React.CSSProperties}>
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
