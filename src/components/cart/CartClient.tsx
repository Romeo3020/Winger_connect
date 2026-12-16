"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui";
import { MinusIcon, PlusIcon } from "@/components/icons";

interface Line {
  id: string;
  productId: string;
  slug: string;
  title: string;
  unitPriceMinor: number;
  quantity: number;
  lineTotalMinor: number;
  available: number;
  imageUrl: string | null;
  sellerName: string;
  isDemo: boolean;
  issue: string | null;
}

export function CartClient({ items }: { items: Line[] }) {
  const router = useRouter();
  const { run, error, submitting } = useSubmit();
  const [busyId, setBusyId] = useState<string | null>(null);

  async function update(line: Line, quantity: number) {
    setBusyId(line.id);
    await run("/api/v1/cart/items/" + line.id, {
      method: quantity === 0 ? "DELETE" : "PATCH",
      body: quantity === 0 ? undefined : { quantity },
      refresh: false,
    });
    setBusyId(null);
    router.refresh();
  }

  return (
    <div>
      {error ? (
        <div className="alert alert-error" role="alert" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      ) : null}
      {items.map((line) => (
        <div key={line.id} className="cart-line">
          <Link href={`/products/${line.slug}`} className="cart-thumb">
            {line.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={line.imageUrl} alt={line.title} />
            ) : null}
          </Link>
          <div className="stack" style={{ gap: "0.3rem" }}>
            <Link href={`/products/${line.slug}`} className="strong small">
              {line.title}
            </Link>
            <span className="tiny muted">Sold by {line.sellerName}</span>
            {line.isDemo ? <Badge tone="demo">Demo listing</Badge> : null}
            {line.issue ? (
              <span className="field-error" style={{ marginTop: "0.2rem" }}>
                {line.issue}
              </span>
            ) : null}
            <div className="row" style={{ gap: "0.8rem", marginTop: "0.35rem" }}>
              <div className="qty" aria-label={`Quantity for ${line.title}`}>
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  disabled={submitting && busyId === line.id}
                  onClick={() => update(line, Math.max(1, line.quantity - 1))}
                >
                  <MinusIcon width={13} height={13} />
                </button>
                <span>{line.quantity}</span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  disabled={(submitting && busyId === line.id) || line.quantity >= line.available}
                  onClick={() => update(line, line.quantity + 1)}
                >
                  <PlusIcon width={13} height={13} />
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => update(line, 0)}
                disabled={submitting && busyId === line.id}
              >
                Remove
              </button>
            </div>
          </div>
          <div className="stack" style={{ alignItems: "flex-end", gap: "0.2rem" }}>
            <span className="price">{formatMoney(line.lineTotalMinor)}</span>
            <span className="tiny muted">{formatMoney(line.unitPriceMinor)} each</span>
          </div>
        </div>
      ))}
    </div>
  );
}
