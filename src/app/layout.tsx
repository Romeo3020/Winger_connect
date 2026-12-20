import type { Metadata, Viewport } from "next";
import { Manrope, Montserrat } from "next/font/google";
import "./globals.css";

const display = Montserrat({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-display-loaded",
  display: "swap",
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
    default: "Winger Connect - Connecting people. Building trust.",
    template: "%s | Winger Connect",
  },
  description:
    "Winger Connect is a marketplace for Tanzanian artisans, gemstone dealers and craft sellers. Browse by category, check seller verification and order with transparent pricing.",
  applicationName: "Winger Connect",
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0b2d6b",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${display.variable} ${sans.variable}`} style={{ "--font-display": "var(--font-display-loaded)", "--font-sans": "var(--font-sans-loaded)" } as React.CSSProperties}>
        {children}
      </body>
    </html>
  );
}
