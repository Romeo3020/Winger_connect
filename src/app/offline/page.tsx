import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "You are offline" };
export default function OfflinePage() {
  return (
    <main className="offline-page">
      <div className="offline-card">
        <span className="brand-mark" aria-hidden>
          W
        </span>
        <h1>You are offline</h1>
        <p>
          Winger Connect needs a connection to show live stock, prices and your orders. Nothing
          was paid or changed while you were offline.
        </p>
        <p className="note">Check your data or Wi-Fi, then try again.</p>
        <Link href="/" className="btn btn-primary">
          Try again
        </Link>
      </div>
    </main>
  );
}
