"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { HeartIcon } from "@/components/icons";

export function SaveButton({
  productId,
  saved = false,
  signedIn = false,
}: {
  productId: string;
  saved?: boolean;
  signedIn?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { run, submitting } = useSubmit<{ saved: boolean }>();
  const [isSaved, setIsSaved] = useState(saved);

  if (!signedIn) {
    return (
      <Link
        href={`/login?next=${encodeURIComponent(pathname)}`}
        className="icon-btn"
        aria-label="Sign in to save this listing"
        title="Sign in to save"
      >
        <HeartIcon />
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={`icon-btn ${isSaved ? "is-saved" : ""}`}
      aria-pressed={isSaved}
      aria-label={isSaved ? "Remove from saved" : "Save this listing"}
      disabled={submitting}
      onClick={async () => {
        const result = await run("/api/v1/wishlist", {
          body: { productId },
          refresh: false,
          onSuccess: (data) => setIsSaved(data.saved),
        });
        if (result) router.refresh();
      }}
    >
      <HeartIcon filled={isSaved} />
    </button>
  );
}
