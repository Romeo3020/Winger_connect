"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { BagIcon, CheckIcon, MinusIcon, PlusIcon } from "@/components/icons";

export function AddToCart({
  productId,
  available,
  size = "md",
  withQuantity = false,
  label = "Add to bag",
}: {
  productId: string;
  available: number;
  size?: "sm" | "md" | "lg";
  withQuantity?: boolean;
  label?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { run, submitting, error, code } = useSubmit();
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);

  if (available <= 0) {
    return (
      <button className={`btn btn-outline ${size === "lg" ? "btn-lg" : ""}`} disabled>
        Sold out
      </button>
    );
  }

  if (code === "UNAUTHENTICATED") {
    return (
      <a className={`btn btn-primary ${size === "lg" ? "btn-lg" : ""}`} href={`/login?next=${encodeURIComponent(pathname)}`}>
        Sign in to order
      </a>
    );
  }

  return (
    <div className="stack" style={{ gap: "0.5rem" }}>
      <div className="row" style={{ gap: "0.6rem", alignItems: "stretch" }}>
        {withQuantity ? (
          <div className="qty" aria-label="Quantity">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
            >
              <MinusIcon width={14} height={14} />
            </button>
            <span aria-live="polite">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(20, Math.min(available, q + 1)))}
              aria-label="Increase quantity"
            >
              <PlusIcon width={14} height={14} />
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className={`btn btn-primary ${size === "lg" ? "btn-lg" : ""} ${size === "sm" ? "btn-sm" : ""}`}
          disabled={submitting || added}
          onClick={async () => {
            const result = await run("/api/v1/cart", {
              body: { productId, quantity: withQuantity ? quantity : 1 },
              refresh: false,
            });
            if (result) {
              setAdded(true);
              router.refresh();
              setTimeout(() => setAdded(false), 2200);
            }
          }}
        >
          {added ? (
            <>
              <CheckIcon width={16} height={16} /> Added
            </>
          ) : (
            <>
              <BagIcon width={16} height={16} /> {submitting ? "Adding…" : label}
            </>
          )}
        </button>
      </div>
      {error ? (
        <p className="field-error" role="alert" style={{ margin: 0 }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
