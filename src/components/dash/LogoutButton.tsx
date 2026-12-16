"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiRequest } from "@/lib/client";

export function LogoutButton({ className = "app-nav-link" }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      style={{ background: "none", border: 0, width: "100%", textAlign: "left", cursor: "pointer" }}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await apiRequest("/api/v1/auth/session", { method: "DELETE" });
        } finally {
          router.push("/");
          router.refresh();
        }
      }}
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
